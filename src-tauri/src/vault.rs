//! Vault file access (docs/obsidian.md).
//!
//! The vault is a folder of Markdown files, either the built-in one or the user's Obsidian vault.
//! Everything here works on paths **relative to the vault root** with forward slashes; the
//! frontend never sends an absolute path. This module is pure `std` so it can be unit-tested
//! without a running app; `commands/vault.rs` is the thin Tauri layer on top.
//!
//! Safety rules, all enforced here and not only in the UI:
//!  * a relative path may not contain `..`, a drive letter, a colon (NTFS streams), reserved
//!    characters or Windows device names;
//!  * **writes** are allowed only inside the *write prefix* (the app folder). Everything else in
//!    the vault is read-only, so choosing an existing Obsidian vault can never damage it;
//!  * a symlink/junction inside the vault cannot be used to reach files outside of it;
//!  * files are replaced atomically (temp file + rename).

use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

/// Directory names never listed, watched or indexed.
const IGNORED_DIRS: [&str; 4] = [".obsidian", ".trash", ".git", "node_modules"];
/// Marker inside temp-file names, so the watcher can skip them.
pub const TEMP_MARKER: &str = ".llg-tmp";
/// Upper bound on the number of entries a scan returns.
const MAX_SCAN_ENTRIES: usize = 300_000;
/// A single note or attachment larger than this is refused.
pub const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultError {
    InvalidPath(String),
    ReadOnly(String),
    NotFound(String),
    Exists(String),
    Conflict(String),
    TooLarge(String),
    Io(String),
}

impl std::fmt::Display for VaultError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidPath(p) => write!(f, "invalid_path: {p}"),
            Self::ReadOnly(p) => write!(f, "read_only: {p}"),
            Self::NotFound(p) => write!(f, "not_found: {p}"),
            Self::Exists(p) => write!(f, "exists: {p}"),
            Self::Conflict(p) => write!(f, "conflict: {p}"),
            Self::TooLarge(p) => write!(f, "too_large: {p}"),
            Self::Io(m) => write!(f, "io: {m}"),
        }
    }
}

impl std::error::Error for VaultError {}

impl From<std::io::Error> for VaultError {
    fn from(error: std::io::Error) -> Self {
        if error.kind() == std::io::ErrorKind::NotFound {
            Self::NotFound(error.to_string())
        } else {
            Self::Io(error.to_string())
        }
    }
}

pub type VaultResult<T> = Result<T, VaultError>;

/// An open vault: its canonical root and the folder the app may write to.
#[derive(Debug, Clone)]
pub struct VaultConfig {
    pub root: PathBuf,
    /// Relative path of the app folder; `""` means the whole vault is writable (built-in vault).
    pub write_prefix: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FileEntry {
    pub path: String,
    pub size: u64,
    pub mtime: i64,
    pub dir: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ReadResult {
    pub path: String,
    pub content: Option<String>,
    pub mtime: i64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct WriteResult {
    pub mtime: i64,
}

// ---- Path rules ---------------------------------------------------------------------------

const RESERVED_NAMES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

fn segment_ok(segment: &str) -> bool {
    if segment.is_empty() || segment == "." || segment == ".." {
        return false;
    }
    if segment.ends_with('.') || segment.ends_with(' ') {
        return false;
    }
    if segment
        .chars()
        .any(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\'))
    {
        return false;
    }
    let stem = segment.split('.').next().unwrap_or(segment).to_uppercase();
    !RESERVED_NAMES.contains(&stem.as_str())
}

/// Validates a path coming from the frontend and returns it with forward slashes.
/// The empty string (the vault root) is only accepted when `allow_root` is set.
pub fn normalize_rel(raw: &str, allow_root: bool) -> VaultResult<String> {
    let unified = raw.replace('\\', "/");
    let trimmed = unified.trim_matches('/');
    if unified.starts_with('/') {
        return Err(VaultError::InvalidPath(raw.to_string()));
    }
    if trimmed.is_empty() {
        return if allow_root {
            Ok(String::new())
        } else {
            Err(VaultError::InvalidPath(raw.to_string()))
        };
    }
    if trimmed.len() > 1024 || !trimmed.split('/').all(segment_ok) {
        return Err(VaultError::InvalidPath(raw.to_string()));
    }
    Ok(trimmed.to_string())
}

fn lower(s: &str) -> String {
    s.to_lowercase()
}

/// `true` when `rel` is the write prefix itself or lies inside it (case-insensitive: NTFS).
pub fn is_writable(rel: &str, write_prefix: &str) -> bool {
    if write_prefix.is_empty() {
        return true;
    }
    let rel = lower(rel);
    let prefix = lower(write_prefix);
    rel == prefix || rel.starts_with(&format!("{prefix}/"))
}

fn is_ignored_dir(name: &str) -> bool {
    IGNORED_DIRS.contains(&name)
}

/// Hidden or temporary entries the app never shows.
pub fn is_hidden_name(name: &str) -> bool {
    name.starts_with('.') || name.contains(TEMP_MARKER)
}

/// `true` for paths the watcher and scanner must skip.
pub fn is_ignored_path(rel: &str) -> bool {
    rel.split('/')
        .any(|segment| is_ignored_dir(segment) || is_hidden_name(segment))
}

fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(0))
}

// ---- Vault ---------------------------------------------------------------------------------

impl VaultConfig {
    /// Opens `root`. With `create` a missing folder is created (the built-in vault); otherwise a
    /// missing folder is an error. The app folder is created when it is not the whole vault.
    pub fn open(root: &Path, write_prefix: &str, create: bool) -> VaultResult<Self> {
        if create {
            fs::create_dir_all(root)?;
        }
        let root = fs::canonicalize(root).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                VaultError::NotFound(root.display().to_string())
            } else {
                VaultError::from(e)
            }
        })?;
        if !root.is_dir() {
            return Err(VaultError::InvalidPath(root.display().to_string()));
        }
        let write_prefix = normalize_rel(write_prefix, true)?;
        let config = Self { root, write_prefix };
        if !config.write_prefix.is_empty() {
            fs::create_dir_all(config.abs(&config.write_prefix))?;
        }
        Ok(config)
    }

    pub fn abs(&self, rel: &str) -> PathBuf {
        let mut path = self.root.clone();
        for segment in rel.split('/').filter(|s| !s.is_empty()) {
            path.push(segment);
        }
        path
    }

    /// Relative path (forward slashes) of an absolute path inside the vault.
    pub fn rel_of(&self, abs: &Path) -> Option<String> {
        let stripped = abs.strip_prefix(&self.root).ok()?;
        let mut parts = Vec::new();
        for component in stripped.components() {
            match component {
                Component::Normal(part) => parts.push(part.to_str()?.to_string()),
                _ => return None,
            }
        }
        Some(parts.join("/"))
    }

    /// Refuses paths whose existing part resolves (through a link) outside the vault.
    fn ensure_inside(&self, abs: &Path) -> VaultResult<()> {
        let mut probe = abs.to_path_buf();
        loop {
            if probe.exists() {
                let real = fs::canonicalize(&probe)?;
                return if real.starts_with(&self.root) {
                    Ok(())
                } else {
                    Err(VaultError::InvalidPath(abs.display().to_string()))
                };
            }
            if !probe.pop() {
                return Err(VaultError::InvalidPath(abs.display().to_string()));
            }
        }
    }

    fn readable(&self, raw: &str) -> VaultResult<(String, PathBuf)> {
        let rel = normalize_rel(raw, false)?;
        let abs = self.abs(&rel);
        self.ensure_inside(&abs)?;
        Ok((rel, abs))
    }

    fn writable(&self, raw: &str) -> VaultResult<(String, PathBuf)> {
        let (rel, abs) = self.readable(raw)?;
        if !is_writable(&rel, &self.write_prefix) {
            return Err(VaultError::ReadOnly(rel));
        }
        Ok((rel, abs))
    }

    // ---- Reading ---------------------------------------------------------------------------

    /// Every file and folder of the vault, skipping `.obsidian`, `.trash`, dot-folders, temp files.
    pub fn scan(&self) -> VaultResult<Vec<FileEntry>> {
        let mut out = Vec::new();
        let mut stack = vec![self.root.clone()];
        while let Some(dir) = stack.pop() {
            let Ok(read) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in read.flatten() {
                let name = entry.file_name();
                let Some(name) = name.to_str() else { continue };
                if is_hidden_name(name) {
                    continue;
                }
                let Ok(file_type) = entry.file_type() else {
                    continue;
                };
                let path = entry.path();
                let Some(rel) = self.rel_of(&path) else {
                    continue;
                };
                // Links are followed only when they stay inside the vault.
                let meta = if file_type.is_symlink() {
                    match fs::canonicalize(&path) {
                        Ok(real) if real.starts_with(&self.root) => fs::metadata(&path),
                        _ => continue,
                    }
                } else {
                    entry.metadata()
                };
                let Ok(meta) = meta else { continue };
                if meta.is_dir() {
                    if is_ignored_dir(name) {
                        continue;
                    }
                    out.push(FileEntry {
                        path: rel,
                        size: 0,
                        mtime: mtime_ms(&meta),
                        dir: true,
                    });
                    stack.push(path);
                } else if meta.is_file() {
                    out.push(FileEntry {
                        path: rel,
                        size: meta.len(),
                        mtime: mtime_ms(&meta),
                        dir: false,
                    });
                }
                if out.len() >= MAX_SCAN_ENTRIES {
                    return Ok(out);
                }
            }
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    pub fn read_text(&self, raw: &str) -> VaultResult<ReadResult> {
        let (rel, abs) = self.readable(raw)?;
        let meta = fs::metadata(&abs)?;
        if meta.len() > MAX_FILE_BYTES {
            return Err(VaultError::TooLarge(rel));
        }
        let bytes = fs::read(&abs)?;
        let text = String::from_utf8_lossy(&bytes);
        let text = text.strip_prefix('\u{feff}').unwrap_or(&text).to_string();
        Ok(ReadResult {
            path: rel,
            content: Some(text),
            mtime: mtime_ms(&meta),
            error: None,
        })
    }

    /// Reads many files; one unreadable file never fails the batch.
    pub fn read_many(&self, paths: &[String]) -> Vec<ReadResult> {
        paths
            .iter()
            .map(|raw| match self.read_text(raw) {
                Ok(result) => result,
                Err(error) => ReadResult {
                    path: raw.clone(),
                    content: None,
                    mtime: 0,
                    error: Some(error.to_string()),
                },
            })
            .collect()
    }

    pub fn read_bytes(&self, raw: &str) -> VaultResult<Vec<u8>> {
        let (rel, abs) = self.readable(raw)?;
        let meta = fs::metadata(&abs)?;
        if meta.len() > MAX_FILE_BYTES {
            return Err(VaultError::TooLarge(rel));
        }
        Ok(fs::read(&abs)?)
    }

    pub fn stat(&self, raw: &str) -> VaultResult<Option<FileEntry>> {
        let (rel, abs) = self.readable(raw)?;
        match fs::metadata(&abs) {
            Ok(meta) => Ok(Some(FileEntry {
                path: rel,
                size: meta.len(),
                mtime: mtime_ms(&meta),
                dir: meta.is_dir(),
            })),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    // ---- Writing (inside the write prefix only) -------------------------------------------------

    fn write_atomic(&self, abs: &Path, bytes: &[u8]) -> VaultResult<i64> {
        if bytes.len() as u64 > MAX_FILE_BYTES {
            return Err(VaultError::TooLarge(abs.display().to_string()));
        }
        let parent = abs
            .parent()
            .ok_or_else(|| VaultError::InvalidPath(abs.display().to_string()))?;
        fs::create_dir_all(parent)?;
        self.ensure_inside(abs)?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let name = abs.file_name().and_then(|n| n.to_str()).unwrap_or("note");
        let tmp = parent.join(format!(".{name}{TEMP_MARKER}-{stamp}"));
        let result = (|| -> std::io::Result<()> {
            let mut file = fs::File::create(&tmp)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            fs::rename(&tmp, abs)
        })();
        if let Err(error) = result {
            let _ = fs::remove_file(&tmp);
            return Err(error.into());
        }
        Ok(fs::metadata(abs).map(|m| mtime_ms(&m))?)
    }

    /// Replaces a file atomically. With `expected_mtime`, fails with `Conflict` when the file on
    /// disk changed since the caller read it.
    pub fn write_text(
        &self,
        raw: &str,
        content: &str,
        expected_mtime: Option<i64>,
    ) -> VaultResult<WriteResult> {
        let (rel, abs) = self.writable(raw)?;
        if let Some(expected) = expected_mtime {
            if let Ok(meta) = fs::metadata(&abs) {
                if mtime_ms(&meta) != expected {
                    return Err(VaultError::Conflict(rel));
                }
            }
        }
        Ok(WriteResult {
            mtime: self.write_atomic(&abs, content.as_bytes())?,
        })
    }

    /// The one write allowed outside the app folder: replacing the text of an **existing**
    /// Markdown file, used to fix links after a rename — only after the user confirmed it.
    pub fn rewrite_existing_text(
        &self,
        raw: &str,
        content: &str,
        expected_mtime: Option<i64>,
    ) -> VaultResult<WriteResult> {
        let (rel, abs) = self.readable(raw)?;
        if !rel.to_lowercase().ends_with(".md") || !abs.is_file() || is_ignored_path(&rel) {
            return Err(VaultError::ReadOnly(rel));
        }
        if let Some(expected) = expected_mtime {
            if mtime_ms(&fs::metadata(&abs)?) != expected {
                return Err(VaultError::Conflict(rel));
            }
        }
        Ok(WriteResult {
            mtime: self.write_atomic(&abs, content.as_bytes())?,
        })
    }

    pub fn write_bytes(&self, raw: &str, bytes: &[u8]) -> VaultResult<WriteResult> {
        let (_, abs) = self.writable(raw)?;
        Ok(WriteResult {
            mtime: self.write_atomic(&abs, bytes)?,
        })
    }

    pub fn mkdir(&self, raw: &str) -> VaultResult<()> {
        let (_, abs) = self.writable(raw)?;
        fs::create_dir_all(&abs)?;
        self.ensure_inside(&abs)
    }

    /// Moves a file or folder. Both ends must be writable; an existing target is never replaced.
    pub fn rename(&self, from: &str, to: &str) -> VaultResult<()> {
        let (_, from_abs) = self.writable(from)?;
        let (to_rel, to_abs) = self.writable(to)?;
        if !from_abs.exists() {
            return Err(VaultError::NotFound(from.to_string()));
        }
        let case_only = from_abs != to_abs
            && from_abs.to_string_lossy().to_lowercase() == to_abs.to_string_lossy().to_lowercase();
        if to_abs.exists() && !case_only {
            return Err(VaultError::Exists(to_rel));
        }
        if let Some(parent) = to_abs.parent() {
            fs::create_dir_all(parent)?;
        }
        self.ensure_inside(&to_abs)?;
        fs::rename(&from_abs, &to_abs)?;
        Ok(())
    }

    /// "Deleting" moves to `<app folder>/.trash/<stamp>-<name>`; nothing is erased for good.
    /// Returns the trash path (relative).
    pub fn trash(&self, raw: &str) -> VaultResult<String> {
        let (rel, abs) = self.writable(raw)?;
        if !abs.exists() {
            return Err(VaultError::NotFound(rel));
        }
        let name = rel.rsplit('/').next().unwrap_or(&rel);
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis());
        let dir = if self.write_prefix.is_empty() {
            ".trash".to_string()
        } else {
            format!("{}/.trash", self.write_prefix)
        };
        let target_rel = format!("{dir}/{stamp}-{name}");
        let target = self.abs(&target_rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        self.ensure_inside(&target)?;
        fs::rename(&abs, &target)?;
        Ok(target_rel)
    }

    /// Entries of the trash folder (relative paths), newest first.
    pub fn list_trash(&self) -> VaultResult<Vec<FileEntry>> {
        let dir = if self.write_prefix.is_empty() {
            ".trash".to_string()
        } else {
            format!("{}/.trash", self.write_prefix)
        };
        let abs = self.abs(&dir);
        let Ok(read) = fs::read_dir(&abs) else {
            return Ok(Vec::new());
        };
        let mut out: Vec<FileEntry> = read
            .flatten()
            .filter_map(|entry| {
                let meta = entry.metadata().ok()?;
                let name = entry.file_name().to_str()?.to_string();
                Some(FileEntry {
                    path: format!("{dir}/{name}"),
                    size: meta.len(),
                    mtime: mtime_ms(&meta),
                    dir: meta.is_dir(),
                })
            })
            .collect();
        out.sort_by_key(|entry| std::cmp::Reverse(entry.mtime));
        Ok(out)
    }

    /// Absolute path of a vault entry, for "reveal in Explorer" / "open in default app".
    pub fn existing_abs(&self, raw: &str) -> VaultResult<PathBuf> {
        let (rel, abs) = self.readable(raw)?;
        if abs.exists() {
            Ok(abs)
        } else {
            Err(VaultError::NotFound(rel))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault(prefix: &str) -> (tempfile::TempDir, VaultConfig) {
        let dir = tempfile::tempdir().unwrap();
        let config = VaultConfig::open(dir.path(), prefix, false).unwrap();
        (dir, config)
    }

    #[test]
    fn normalizes_and_rejects_paths() {
        assert_eq!(normalize_rel("a\\b/c.md", false).unwrap(), "a/b/c.md");
        assert_eq!(
            normalize_rel("Заметки/Идея.md", false).unwrap(),
            "Заметки/Идея.md"
        );
        assert_eq!(normalize_rel("", true).unwrap(), "");
        for bad in [
            "",
            "/abs.md",
            "../x.md",
            "a/../b.md",
            "a//b.md",
            "C:/x.md",
            "a/b:stream",
            "a/CON.md",
            "a/nul",
            "a/b.",
            "a/b ",
            "a/<x>.md",
            "a/q?.md",
            "a/./b.md",
        ] {
            assert!(
                normalize_rel(bad, false).is_err(),
                "{bad:?} must be rejected"
            );
        }
    }

    #[test]
    fn write_prefix_is_case_insensitive_and_exact() {
        assert!(is_writable("LifeLikeGame/Goals/a.md", "LifeLikeGame"));
        assert!(is_writable("lifelikegame/a.md", "LifeLikeGame"));
        assert!(is_writable("LifeLikeGame", "LifeLikeGame"));
        assert!(!is_writable("LifeLikeGame2/a.md", "LifeLikeGame"));
        assert!(!is_writable("Other/a.md", "LifeLikeGame"));
        assert!(is_writable("anything/a.md", ""));
    }

    #[test]
    fn writes_only_inside_the_app_folder() {
        let (dir, vault) = vault("App");
        fs::write(dir.path().join("Mine.md"), "mine").unwrap();
        assert!(vault.write_text("App/Notes/a.md", "hello", None).is_ok());
        assert_eq!(
            fs::read_to_string(dir.path().join("App/Notes/a.md")).unwrap(),
            "hello"
        );
        assert_eq!(
            vault.write_text("Mine.md", "x", None),
            Err(VaultError::ReadOnly("Mine.md".into()))
        );
        assert!(matches!(
            vault.write_bytes("Elsewhere/a.png", &[1]),
            Err(VaultError::ReadOnly(_))
        ));
        assert!(matches!(
            vault.mkdir("Elsewhere"),
            Err(VaultError::ReadOnly(_))
        ));
        assert!(matches!(
            vault.rename("App/Notes/a.md", "Mine2.md"),
            Err(VaultError::ReadOnly(_))
        ));
        assert!(matches!(
            vault.rename("Mine.md", "App/Mine.md"),
            Err(VaultError::ReadOnly(_))
        ));
        assert!(matches!(
            vault.trash("Mine.md"),
            Err(VaultError::ReadOnly(_))
        ));
        assert_eq!(
            fs::read_to_string(dir.path().join("Mine.md")).unwrap(),
            "mine"
        );
    }

    #[test]
    fn rewrites_only_existing_markdown_outside_the_app_folder() {
        let (dir, vault) = vault("App");
        fs::write(dir.path().join("Mine.md"), "[[Old]]").unwrap();
        fs::write(dir.path().join("pic.png"), "x").unwrap();
        vault
            .rewrite_existing_text("Mine.md", "[[New]]", None)
            .unwrap();
        assert_eq!(
            fs::read_to_string(dir.path().join("Mine.md")).unwrap(),
            "[[New]]"
        );
        assert!(matches!(
            vault.rewrite_existing_text("Created.md", "x", None),
            Err(VaultError::ReadOnly(_)) | Err(VaultError::NotFound(_))
        ));
        assert!(!dir.path().join("Created.md").exists());
        assert!(matches!(
            vault.rewrite_existing_text("pic.png", "x", None),
            Err(VaultError::ReadOnly(_))
        ));
        assert!(vault
            .rewrite_existing_text(".obsidian/x.md", "x", None)
            .is_err());
    }

    #[test]
    fn reads_the_whole_vault() {
        let (dir, vault) = vault("App");
        fs::write(dir.path().join("Mine.md"), "\u{feff}mine").unwrap();
        let read = vault.read_text("Mine.md").unwrap();
        assert_eq!(read.content.as_deref(), Some("mine"));
        let many = vault.read_many(&["Mine.md".into(), "Nope.md".into(), "../x".into()]);
        assert!(many[0].content.is_some());
        assert!(many[1].error.as_deref().unwrap().starts_with("not_found"));
        assert!(many[2]
            .error
            .as_deref()
            .unwrap()
            .starts_with("invalid_path"));
    }

    #[test]
    fn atomic_write_leaves_no_temp_file_and_detects_conflicts() {
        let (dir, vault) = vault("");
        let first = vault.write_text("a.md", "one", None).unwrap();
        assert!(vault.write_text("a.md", "two", Some(first.mtime)).is_ok());
        assert_eq!(
            vault.write_text("a.md", "three", Some(first.mtime - 5000)),
            Err(VaultError::Conflict("a.md".into()))
        );
        let names: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec!["a.md".to_string()]);
    }

    #[test]
    fn scan_skips_hidden_and_ignored_entries() {
        let (dir, vault) = vault("App");
        fs::create_dir_all(dir.path().join(".obsidian")).unwrap();
        fs::write(dir.path().join(".obsidian/app.json"), "{}").unwrap();
        fs::create_dir_all(dir.path().join("App/.trash")).unwrap();
        fs::write(dir.path().join("App/.trash/old.md"), "x").unwrap();
        fs::write(dir.path().join("App/.hidden.md"), "x").unwrap();
        fs::write(dir.path().join("App/.a.md.llg-tmp-1"), "x").unwrap();
        fs::write(dir.path().join("App/n.md"), "x").unwrap();
        fs::write(dir.path().join("Mine.md"), "x").unwrap();
        let paths: Vec<String> = vault.scan().unwrap().into_iter().map(|e| e.path).collect();
        assert_eq!(paths, vec!["App", "App/n.md", "Mine.md"]);
    }

    #[test]
    fn rename_refuses_to_overwrite_and_trash_keeps_the_file() {
        let (dir, vault) = vault("App");
        vault.write_text("App/a.md", "a", None).unwrap();
        vault.write_text("App/b.md", "b", None).unwrap();
        assert!(matches!(
            vault.rename("App/a.md", "App/b.md"),
            Err(VaultError::Exists(_))
        ));
        vault.rename("App/a.md", "App/sub/c.md").unwrap();
        assert!(dir.path().join("App/sub/c.md").exists());
        let trashed = vault.trash("App/sub/c.md").unwrap();
        assert!(trashed.starts_with("App/.trash/"));
        assert!(!dir.path().join("App/sub/c.md").exists());
        assert_eq!(fs::read_to_string(dir.path().join(&trashed)).unwrap(), "a");
        assert_eq!(vault.list_trash().unwrap().len(), 1);
    }

    #[test]
    fn case_only_rename_is_allowed() {
        let (_dir, vault) = vault("");
        vault.write_text("note.md", "x", None).unwrap();
        vault.rename("note.md", "Note.md").unwrap();
    }

    #[test]
    fn missing_vault_folder_is_an_error_unless_created() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("nope");
        assert!(matches!(
            VaultConfig::open(&missing, "", false),
            Err(VaultError::NotFound(_))
        ));
        assert!(VaultConfig::open(&missing, "", true).is_ok());
    }

    #[test]
    fn ignores_paths_in_dot_and_special_folders() {
        assert!(is_ignored_path(".obsidian/app.json"));
        assert!(is_ignored_path("App/.trash/x.md"));
        assert!(is_ignored_path("App/.x.md.llg-tmp-5"));
        assert!(!is_ignored_path("App/Notes/x.md"));
    }
}
