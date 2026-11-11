//! Backups, restore and other "Data" chores (docs/build-release.md "Backup & restore",
//! docs/features/settings.md "Data").
//!
//! A backup is one `.zip`:
//!   manifest.json            app version, schema version, date, kind, row counts
//!   db/lifelikegame.db       a consistent snapshot taken with `VACUUM INTO`
//!   assets/...               avatars, sounds, backgrounds
//!   vault/...                optional copy of the app's note folder
//!
//! Restoring never touches the open database: the archive is validated and unpacked into
//! `restore-pending/`, the app restarts, and `apply_pending_restore` swaps the files in `setup`,
//! before the frontend opens the database again.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::{ConnectOptions, Connection, Row};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const MANIFEST_NAME: &str = "manifest.json";
pub const MANIFEST_FORMAT: u32 = 1;
const BACKUP_PREFIX: &str = "LifeLikeGame-backup-";
const PENDING_DIR: &str = "restore-pending";
const READY_MARKER: &str = "READY";
const REPORT_FILE: &str = "restore-report.json";
/// The snapshot inside the archive always has this name, whatever the live file is called.
const ZIP_DB_PATH: &str = "db/lifelikegame.db";
/// A restored archive bigger than this is refused (a typo'd file, a zip bomb).
const MAX_UNPACKED_BYTES: u64 = 4 * 1024 * 1024 * 1024;

/// Tables counted in the manifest (shown as the preview before a restore).
pub const COUNTED_TABLES: &[&str] = &[
    "goals",
    "milestones",
    "tasks",
    "habits",
    "habit_logs",
    "skill_trees",
    "skills",
    "achievements",
    "notes",
    "reviews",
    "focus_sessions",
    "xp_events",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BackupKind {
    /// Made by the auto-backup timer; only these are pruned.
    Auto,
    /// "Создать копию сейчас" / export.
    Manual,
    /// Taken automatically right before an import or a restore.
    Safety,
}

impl BackupKind {
    fn suffix(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Manual => "manual",
            Self::Safety => "safety",
        }
    }

    fn from_suffix(suffix: &str) -> Option<Self> {
        match suffix {
            "auto" => Some(Self::Auto),
            "manual" => Some(Self::Manual),
            "safety" => Some(Self::Safety),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: u32,
    pub app: String,
    pub app_version: String,
    pub schema_version: i64,
    pub created_at: String,
    pub kind: BackupKind,
    pub includes_vault: bool,
    /// The vault copy is the built-in vault (restored in place) rather than a folder inside the
    /// user's Obsidian vault (restored next to it, never over it).
    pub vault_builtin: bool,
    pub counts: Vec<(String, i64)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub name: String,
    pub size: u64,
    /// Milliseconds since the Unix epoch.
    pub modified: i64,
    pub kind: BackupKind,
}

/// `LifeLikeGame-backup-20261111-093000-auto.zip` from a `YYYYMMDD-HHMMSS` stamp.
pub fn backup_file_name(stamp: &str, kind: BackupKind) -> String {
    format!("{BACKUP_PREFIX}{stamp}-{}.zip", kind.suffix())
}

/// Parses a name made by `backup_file_name` (anything else is not ours and is never touched).
pub fn parse_backup_name(name: &str) -> Option<BackupKind> {
    let rest = name.strip_prefix(BACKUP_PREFIX)?.strip_suffix(".zip")?;
    let (stamp, suffix) = rest.rsplit_once('-')?;
    let valid_stamp = stamp.len() == 15
        && stamp.chars().enumerate().all(|(i, c)| {
            if i == 8 {
                c == '-'
            } else {
                c.is_ascii_digit()
            }
        });
    if !valid_stamp {
        return None;
    }
    BackupKind::from_suffix(suffix)
}

/// Backups in `dir`, newest first. A missing folder is an empty list.
pub fn list_backups(dir: &Path) -> io::Result<Vec<BackupEntry>> {
    let mut entries = Vec::new();
    let read = match fs::read_dir(dir) {
        Ok(read) => read,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(entries),
        Err(error) => return Err(error),
    };
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(kind) = parse_backup_name(&name) else {
            continue;
        };
        let meta = entry.metadata()?;
        if !meta.is_file() {
            continue;
        }
        let modified = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX));
        entries.push(BackupEntry {
            name,
            size: meta.len(),
            modified,
            kind,
        });
    }
    // The stamp in the name sorts chronologically; the name is the stable order.
    entries.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(entries)
}

/// Deletes the oldest automatic backups so that at most `keep` remain. Manual and safety copies
/// are never removed by this. Returns how many files were deleted.
pub fn prune_backups(dir: &Path, keep: usize) -> io::Result<usize> {
    let autos: Vec<BackupEntry> = list_backups(dir)?
        .into_iter()
        .filter(|entry| entry.kind == BackupKind::Auto)
        .collect();
    let mut removed = 0;
    for entry in autos.iter().skip(keep) {
        fs::remove_file(dir.join(&entry.name))?;
        removed += 1;
    }
    Ok(removed)
}

fn sqlite_options(path: &Path) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(false)
        .read_only(true)
        .disable_statement_logging()
}

/// Writes a consistent copy of the live database to `out` (`VACUUM INTO` works on a read-only
/// connection and sees everything committed, including what still sits in the WAL) and returns
/// the schema version and the row counts of the main tables.
pub async fn snapshot_database(
    db_path: &Path,
    out: &Path,
) -> Result<(i64, Vec<(String, i64)>), String> {
    if out.exists() {
        fs::remove_file(out).map_err(|e| e.to_string())?;
    }
    let mut conn = sqlite_options(db_path)
        .connect()
        .await
        .map_err(|e| format!("open database: {e}"))?;
    sqlx::query("VACUUM INTO ?")
        .bind(out.display().to_string())
        .execute(&mut conn)
        .await
        .map_err(|e| format!("snapshot: {e}"))?;
    let info = database_info(&mut conn).await;
    let _ = conn.close().await;
    info
}

async fn database_info(
    conn: &mut sqlx::SqliteConnection,
) -> Result<(i64, Vec<(String, i64)>), String> {
    let version: i64 =
        sqlx::query("SELECT COALESCE(MAX(version), 0) AS v FROM _sqlx_migrations WHERE success = 1")
            .fetch_one(&mut *conn)
            .await
            .map(|row| row.get::<i64, _>("v"))
            .unwrap_or(0);
    let mut counts = Vec::new();
    for table in COUNTED_TABLES {
        // Table names come from the constant list above, never from input.
        let sql = format!("SELECT COUNT(*) AS n FROM {table}");
        if let Ok(row) = sqlx::query(&sql).fetch_one(&mut *conn).await {
            counts.push(((*table).to_string(), row.get::<i64, _>("n")));
        }
    }
    Ok((version, counts))
}

/// Reads the schema version of a database file (used to double-check a staged restore).
pub async fn schema_version_of(path: &Path) -> Result<i64, String> {
    let mut conn = sqlite_options(path)
        .connect()
        .await
        .map_err(|e| format!("open database: {e}"))?;
    let info = database_info(&mut conn).await;
    let _ = conn.close().await;
    info.map(|(version, _)| version)
}

fn add_dir_to_zip(
    zip: &mut ZipWriter<File>,
    dir: &Path,
    prefix: &str,
    options: SimpleFileOptions,
) -> io::Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let mut children: Vec<_> = fs::read_dir(&current)?.flatten().collect();
        children.sort_by_key(fs::DirEntry::file_name);
        for entry in children {
            let path = entry.path();
            let file_type = entry.file_type()?;
            // Symlinks are skipped: a backup must not follow links out of the folder.
            if file_type.is_symlink() {
                continue;
            }
            let relative = path
                .strip_prefix(dir)
                .map_err(|e| io::Error::other(e.to_string()))?
                .components()
                .map(|c| c.as_os_str().to_string_lossy().to_string())
                .collect::<Vec<_>>()
                .join("/");
            if file_type.is_dir() {
                // The vault's own trash and Obsidian's config are not notes.
                if relative == ".trash" || relative.ends_with("/.trash") {
                    continue;
                }
                stack.push(path);
            } else {
                zip.start_file(format!("{prefix}/{relative}"), options)
                    .map_err(io::Error::other)?;
                let mut file = File::open(&path)?;
                io::copy(&mut file, zip)?;
            }
        }
    }
    Ok(())
}

pub struct ZipInputs<'a> {
    pub db_snapshot: &'a Path,
    pub assets_dir: Option<&'a Path>,
    pub vault_dir: Option<&'a Path>,
    pub manifest: &'a Manifest,
}

/// Writes the archive through a `.part` file and renames it, so a failure never leaves a broken
/// backup behind that looks complete.
pub fn write_backup_zip(target: &Path, inputs: &ZipInputs<'_>) -> io::Result<()> {
    let mut part = target.as_os_str().to_os_string();
    part.push(".part");
    let part = PathBuf::from(part);
    let result = (|| -> io::Result<()> {
        let file = File::create(&part)?;
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .large_file(true);
        zip.start_file(MANIFEST_NAME, options)
            .map_err(io::Error::other)?;
        let json = serde_json::to_vec_pretty(inputs.manifest).map_err(io::Error::other)?;
        zip.write_all(&json)?;
        zip.start_file(ZIP_DB_PATH, options)
            .map_err(io::Error::other)?;
        let mut db = File::open(inputs.db_snapshot)?;
        io::copy(&mut db, &mut zip)?;
        if let Some(assets) = inputs.assets_dir {
            add_dir_to_zip(&mut zip, assets, "assets", options)?;
        }
        if let Some(vault) = inputs.vault_dir {
            add_dir_to_zip(&mut zip, vault, "vault", options)?;
        }
        zip.finish().map_err(io::Error::other)?;
        Ok(())
    })();
    match result {
        Ok(()) => fs::rename(&part, target),
        Err(error) => {
            let _ = fs::remove_file(&part);
            Err(error)
        }
    }
}

/// Reads and checks `manifest.json` of an archive.
pub fn read_manifest(zip_path: &Path) -> Result<Manifest, String> {
    let file = File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|_| "not_a_backup".to_string())?;
    let mut entry = archive
        .by_name(MANIFEST_NAME)
        .map_err(|_| "not_a_backup".to_string())?;
    let mut text = String::new();
    entry
        .by_ref()
        .take(1024 * 1024)
        .read_to_string(&mut text)
        .map_err(|_| "not_a_backup".to_string())?;
    let manifest: Manifest = serde_json::from_str(&text).map_err(|_| "not_a_backup".to_string())?;
    if manifest.app != "LifeLikeGame" || manifest.format != MANIFEST_FORMAT {
        return Err("not_a_backup".into());
    }
    Ok(manifest)
}

/// Refuses an archive made by a newer version of the app (its schema is unknown to us).
pub fn check_schema(manifest: &Manifest, latest_schema: i64) -> Result<(), String> {
    if manifest.schema_version > latest_schema {
        Err("newer_schema".into())
    } else if manifest.schema_version < 1 {
        Err("not_a_backup".into())
    } else {
        Ok(())
    }
}

/// Unpacks a validated archive into `<data>/restore-pending/` and marks it ready. Only the known
/// top-level folders are extracted, and every name goes through `enclosed_name` (no `..`, no
/// absolute paths).
pub fn stage_restore(
    zip_path: &Path,
    data_dir: &Path,
    latest_schema: i64,
) -> Result<Manifest, String> {
    let manifest = read_manifest(zip_path)?;
    check_schema(&manifest, latest_schema)?;
    let pending = data_dir.join(PENDING_DIR);
    if pending.exists() {
        fs::remove_dir_all(&pending).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(&pending).map_err(|e| e.to_string())?;

    let result = (|| -> Result<(), String> {
        let file = File::open(zip_path).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(file).map_err(|_| "not_a_backup".to_string())?;
        let mut total: u64 = 0;
        let mut has_db = false;
        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).map_err(|e| e.to_string())?;
            let Some(name) = entry.enclosed_name() else {
                continue;
            };
            let top = name
                .components()
                .next()
                .map(|c| c.as_os_str().to_string_lossy().to_string())
                .unwrap_or_default();
            let allowed = matches!(top.as_str(), "db" | "assets" | "vault" | MANIFEST_NAME);
            if !allowed || entry.is_dir() {
                continue;
            }
            total = total.saturating_add(entry.size());
            if total > MAX_UNPACKED_BYTES {
                return Err("too_large".into());
            }
            let out = pending.join(&name);
            if let Some(parent) = out.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut writer = File::create(&out).map_err(|e| e.to_string())?;
            io::copy(&mut entry, &mut writer).map_err(|e| e.to_string())?;
            if name == Path::new(ZIP_DB_PATH) {
                has_db = true;
            }
        }
        if !has_db {
            return Err("not_a_backup".into());
        }
        fs::write(pending.join(READY_MARKER), b"ok").map_err(|e| e.to_string())
    })();

    if let Err(error) = result {
        let _ = fs::remove_dir_all(&pending);
        return Err(error);
    }
    Ok(manifest)
}

/// The path of the database staged by `stage_restore`.
pub fn staged_db(data_dir: &Path) -> PathBuf {
    data_dir.join(PENDING_DIR).join(ZIP_DB_PATH)
}

/// Drops a staged restore (used when a final check fails before the restart).
pub fn discard_pending(data_dir: &Path) {
    let _ = fs::remove_dir_all(data_dir.join(PENDING_DIR));
}

fn move_dir(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    if to.exists() {
        fs::remove_dir_all(to)?;
    }
    fs::rename(from, to)
}

/// What a finished restore did; the frontend reads it once after the restart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub manifest: Manifest,
    /// Where an Obsidian vault copy was unpacked (it never replaces the user's vault).
    pub vault_copy: Option<String>,
}

/// Runs in `setup`, before the frontend opens the database: swaps in a staged restore.
/// `stamp` names the folders of what was replaced (`YYYYMMDD-HHMMSS`).
pub fn apply_pending_restore(
    data_dir: &Path,
    db_file: &str,
    stamp: &str,
) -> io::Result<Option<RestoreReport>> {
    let pending = data_dir.join(PENDING_DIR);
    if !pending.join(READY_MARKER).is_file() {
        if pending.exists() {
            // A half-written staging folder from a crash: never apply it.
            fs::remove_dir_all(&pending)?;
        }
        return Ok(None);
    }
    let manifest_text = fs::read_to_string(pending.join(MANIFEST_NAME))?;
    let manifest: Manifest = serde_json::from_str(&manifest_text).map_err(io::Error::other)?;

    // The database: the WAL and shared-memory files belong to the old one.
    let db_path = data_dir.join(db_file);
    for suffix in ["-wal", "-shm"] {
        let side = data_dir.join(format!("{db_file}{suffix}"));
        if side.exists() {
            fs::remove_file(side)?;
        }
    }
    if db_path.exists() {
        fs::remove_file(&db_path)?;
    }
    fs::rename(pending.join(ZIP_DB_PATH), &db_path)?;

    // Assets: replaced as a whole (an archive without assets leaves an empty folder).
    let assets = data_dir.join("assets");
    if assets.exists() {
        fs::remove_dir_all(&assets)?;
    }
    let staged_assets = pending.join("assets");
    if staged_assets.is_dir() {
        fs::rename(&staged_assets, &assets)?;
    }

    // The vault copy: the built-in vault is replaced (the old one is kept in backups/), an
    // Obsidian folder copy is unpacked next to the data and never over the user's vault.
    let mut vault_copy = None;
    let staged_vault = pending.join("vault");
    if staged_vault.is_dir() {
        if manifest.vault_builtin {
            let vault = data_dir.join("vault");
            if vault.exists() {
                move_dir(
                    &vault,
                    &data_dir
                        .join("backups")
                        .join(format!("vault-before-restore-{stamp}")),
                )?;
            }
            fs::rename(&staged_vault, &vault)?;
        } else {
            let target = data_dir.join(format!("restored-vault-{stamp}"));
            move_dir(&staged_vault, &target)?;
            vault_copy = Some(target.display().to_string());
        }
    }

    fs::remove_dir_all(&pending)?;
    let report = RestoreReport {
        manifest,
        vault_copy,
    };
    fs::write(
        data_dir.join(REPORT_FILE),
        serde_json::to_vec(&report).map_err(io::Error::other)?,
    )?;
    Ok(Some(report))
}

/// Returns (and removes) the report of a restore applied at this start.
pub fn take_restore_report(data_dir: &Path) -> Option<RestoreReport> {
    let path = data_dir.join(REPORT_FILE);
    let text = fs::read_to_string(&path).ok()?;
    let _ = fs::remove_file(&path);
    serde_json::from_str(&text).ok()
}

/// Deletes rotated log files and empties the current one (the logger keeps it open).
pub fn clear_logs(logs_dir: &Path, current: &str) -> io::Result<usize> {
    let mut removed = 0;
    let read = match fs::read_dir(logs_dir) {
        Ok(read) => read,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(error),
    };
    for entry in read.flatten() {
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("log") {
            continue;
        }
        if entry.file_name().to_string_lossy() == current {
            fs::OpenOptions::new().write(true).truncate(true).open(&path)?;
        } else {
            fs::remove_file(&path)?;
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn manifest(schema: i64, vault_builtin: bool) -> Manifest {
        Manifest {
            format: MANIFEST_FORMAT,
            app: "LifeLikeGame".into(),
            app_version: "0.1.0".into(),
            schema_version: schema,
            created_at: "2026-11-11T09:30:00Z".into(),
            kind: BackupKind::Manual,
            includes_vault: true,
            vault_builtin,
            counts: vec![("tasks".into(), 3)],
        }
    }

    #[test]
    fn names_round_trip_and_foreign_files_are_ignored() {
        let name = backup_file_name("20261111-093000", BackupKind::Auto);
        assert_eq!(name, "LifeLikeGame-backup-20261111-093000-auto.zip");
        assert_eq!(parse_backup_name(&name), Some(BackupKind::Auto));
        for other in [
            "pre-migration-7.db",
            "LifeLikeGame-backup-2026-auto.zip",
            "LifeLikeGame-backup-20261111-093000-other.zip",
            "LifeLikeGame-backup-20261111x093000-auto.zip",
            "LifeLikeGame-backup-20261111-093000-auto.zip.part",
        ] {
            assert_eq!(parse_backup_name(other), None, "{other}");
        }
    }

    #[test]
    fn prune_keeps_the_newest_autos_and_every_manual_copy() {
        let dir = tempdir().unwrap();
        for (stamp, kind) in [
            ("20261101-000000", BackupKind::Auto),
            ("20261102-000000", BackupKind::Auto),
            ("20261103-000000", BackupKind::Manual),
            ("20261104-000000", BackupKind::Auto),
            ("20261105-000000", BackupKind::Safety),
        ] {
            fs::write(dir.path().join(backup_file_name(stamp, kind)), b"x").unwrap();
        }
        fs::write(dir.path().join("notes.txt"), b"mine").unwrap();

        assert_eq!(prune_backups(dir.path(), 1).unwrap(), 2);
        let names: Vec<String> = list_backups(dir.path())
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(
            names,
            vec![
                backup_file_name("20261105-000000", BackupKind::Safety),
                backup_file_name("20261104-000000", BackupKind::Auto),
                backup_file_name("20261103-000000", BackupKind::Manual),
            ]
        );
        assert!(dir.path().join("notes.txt").exists());
    }

    #[test]
    fn listing_a_missing_folder_is_empty() {
        let dir = tempdir().unwrap();
        assert!(list_backups(&dir.path().join("nope")).unwrap().is_empty());
    }

    fn make_archive(dir: &Path, manifest: &Manifest) -> PathBuf {
        let snapshot = dir.join("snap.db");
        fs::write(&snapshot, b"restored-db").unwrap();
        let assets = dir.join("src-assets");
        fs::create_dir_all(assets.join("avatars")).unwrap();
        fs::write(assets.join("avatars").join("a.webp"), b"img").unwrap();
        let vault = dir.join("src-vault");
        fs::create_dir_all(vault.join("Notes")).unwrap();
        fs::create_dir_all(vault.join(".trash")).unwrap();
        fs::write(vault.join("Notes").join("n.md"), b"# note").unwrap();
        fs::write(vault.join(".trash").join("old.md"), b"gone").unwrap();
        let target = dir.join("backup.zip");
        write_backup_zip(
            &target,
            &ZipInputs {
                db_snapshot: &snapshot,
                assets_dir: Some(&assets),
                vault_dir: Some(&vault),
                manifest,
            },
        )
        .unwrap();
        target
    }

    #[test]
    fn a_backup_restores_byte_for_byte_after_the_restart() {
        let dir = tempdir().unwrap();
        let archive = make_archive(dir.path(), &manifest(7, true));
        assert_eq!(read_manifest(&archive).unwrap(), manifest(7, true));

        let data = dir.path().join("data");
        fs::create_dir_all(data.join("assets").join("old")).unwrap();
        fs::create_dir_all(data.join("vault")).unwrap();
        fs::write(data.join("vault").join("current.md"), b"current").unwrap();
        fs::write(data.join("lifelikegame.db"), b"live-db").unwrap();
        fs::write(data.join("lifelikegame.db-wal"), b"live-wal").unwrap();

        stage_restore(&archive, &data, 7).unwrap();
        // Nothing live changed yet.
        assert_eq!(fs::read(data.join("lifelikegame.db")).unwrap(), b"live-db");

        let report = apply_pending_restore(&data, "lifelikegame.db", "20261111-100000")
            .unwrap()
            .unwrap();
        assert_eq!(report.vault_copy, None);
        assert_eq!(fs::read(data.join("lifelikegame.db")).unwrap(), b"restored-db");
        assert!(!data.join("lifelikegame.db-wal").exists());
        assert_eq!(
            fs::read(data.join("assets").join("avatars").join("a.webp")).unwrap(),
            b"img"
        );
        assert!(!data.join("assets").join("old").exists());
        assert_eq!(
            fs::read(data.join("vault").join("Notes").join("n.md")).unwrap(),
            b"# note"
        );
        assert!(!data.join("vault").join(".trash").exists());
        assert!(data
            .join("backups")
            .join("vault-before-restore-20261111-100000")
            .join("current.md")
            .exists());
        assert!(!data.join(PENDING_DIR).exists());
        assert_eq!(take_restore_report(&data), Some(report));
        assert_eq!(take_restore_report(&data), None);
    }

    #[test]
    fn an_obsidian_vault_copy_lands_next_to_the_data() {
        let dir = tempdir().unwrap();
        let archive = make_archive(dir.path(), &manifest(7, false));
        let data = dir.path().join("data");
        fs::create_dir_all(&data).unwrap();
        stage_restore(&archive, &data, 7).unwrap();
        let report = apply_pending_restore(&data, "lifelikegame.db", "20261111-100000")
            .unwrap()
            .unwrap();
        let copy = data.join("restored-vault-20261111-100000");
        assert_eq!(report.vault_copy, Some(copy.display().to_string()));
        assert!(copy.join("Notes").join("n.md").exists());
        assert!(!data.join("vault").exists());
    }

    #[test]
    fn a_newer_schema_is_refused_and_nothing_is_staged() {
        let dir = tempdir().unwrap();
        let archive = make_archive(dir.path(), &manifest(9, true));
        let data = dir.path().join("data");
        assert_eq!(
            stage_restore(&archive, &data, 7).unwrap_err(),
            "newer_schema"
        );
        assert!(!data.join(PENDING_DIR).exists());
    }

    #[test]
    fn a_foreign_zip_is_not_a_backup() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("other.zip");
        let mut zip = ZipWriter::new(File::create(&path).unwrap());
        zip.start_file("readme.txt", SimpleFileOptions::default())
            .unwrap();
        zip.write_all(b"hello").unwrap();
        zip.finish().unwrap();
        assert_eq!(read_manifest(&path).unwrap_err(), "not_a_backup");
        fs::write(dir.path().join("plain.zip"), b"not a zip").unwrap();
        assert_eq!(
            read_manifest(&dir.path().join("plain.zip")).unwrap_err(),
            "not_a_backup"
        );
    }

    #[test]
    fn an_unfinished_staging_folder_is_dropped_not_applied() {
        let dir = tempdir().unwrap();
        let pending = dir.path().join(PENDING_DIR).join("db");
        fs::create_dir_all(&pending).unwrap();
        fs::write(pending.join("lifelikegame.db"), b"half").unwrap();
        fs::write(dir.path().join("lifelikegame.db"), b"live").unwrap();
        assert_eq!(
            apply_pending_restore(dir.path(), "lifelikegame.db", "x").unwrap(),
            None
        );
        assert_eq!(fs::read(dir.path().join("lifelikegame.db")).unwrap(), b"live");
        assert!(!dir.path().join(PENDING_DIR).exists());
    }

    #[test]
    fn snapshot_copies_committed_rows_and_reads_the_schema_version() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("live.db");
        tauri::async_runtime::block_on(async {
            let mut conn = SqliteConnectOptions::new()
                .filename(&db)
                .create_if_missing(true)
                .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
                .connect()
                .await
                .unwrap();
            for sql in [
                "CREATE TABLE _sqlx_migrations (version INTEGER, success INTEGER)",
                "INSERT INTO _sqlx_migrations VALUES (6, 1), (7, 1)",
                "CREATE TABLE tasks (id TEXT)",
                "INSERT INTO tasks VALUES ('a'), ('b')",
            ] {
                sqlx::query(sql).execute(&mut conn).await.unwrap();
            }
            let out = dir.path().join("snap.db");
            let (version, counts) = snapshot_database(&db, &out).await.unwrap();
            assert_eq!(version, 7);
            assert_eq!(counts, vec![("tasks".to_string(), 2)]);
            assert_eq!(schema_version_of(&out).await.unwrap(), 7);
            conn.close().await.unwrap();
        });
    }

    #[test]
    fn clearing_logs_keeps_the_current_file_empty() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("lifelikegame.log"), b"now").unwrap();
        fs::write(dir.path().join("lifelikegame_2026-11-01.log"), b"old").unwrap();
        fs::write(dir.path().join("keep.txt"), b"x").unwrap();
        assert_eq!(clear_logs(dir.path(), "lifelikegame.log").unwrap(), 1);
        assert_eq!(fs::read(dir.path().join("lifelikegame.log")).unwrap(), b"");
        assert!(dir.path().join("keep.txt").exists());
    }
}
