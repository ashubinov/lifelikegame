//! Tauri commands over `crate::vault` (docs/obsidian.md). Paths are always relative to the vault
//! root; the guard rules live in `vault.rs`.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::vault::{FileEntry, ReadResult, VaultConfig, WriteResult};
use crate::vault_watch::VaultWatcher;

/// The currently open vault and its watcher.
#[derive(Default)]
pub struct VaultState {
    config: Mutex<Option<VaultConfig>>,
    watcher: Mutex<Option<VaultWatcher>>,
}

impl VaultState {
    /// (root, app folder prefix) of the open vault, for the optional vault copy in backups.
    pub fn backup_source(&self) -> Option<(PathBuf, String)> {
        let guard = self.config.lock().ok()?;
        let config = guard.as_ref()?;
        Some((config.root.clone(), config.write_prefix.clone()))
    }

    fn config(&self) -> Result<VaultConfig, String> {
        self.config
            .lock()
            .map_err(|_| "vault state poisoned".to_string())?
            .clone()
            .ok_or_else(|| "no_vault: the vault is not configured".to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInfo {
    /// Absolute root (display only; the frontend never sends it back).
    pub root: String,
    pub write_prefix: String,
    /// Folder name of the vault, used for `obsidian://open?vault=`.
    pub name: String,
    /// The vault has a `.obsidian` folder, i.e. it is (or was) opened in Obsidian.
    pub has_obsidian: bool,
    /// Text of `.obsidian/daily-notes.json` (only filled by `vault_probe`), to prefill the daily
    /// notes settings during onboarding.
    pub daily_notes_config: Option<String>,
}

fn info(config: &VaultConfig) -> VaultInfo {
    VaultInfo {
        root: config
            .root
            .display()
            .to_string()
            .trim_start_matches(r"\\?\")
            .to_string(),
        write_prefix: config.write_prefix.clone(),
        name: config
            .root
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("vault")
            .to_string(),
        has_obsidian: config.root.join(".obsidian").is_dir(),
        daily_notes_config: None,
    }
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Opens a vault. `builtin` uses `<appData>/vault` (created when missing); otherwise `root` is the
/// user's folder and must already exist. Stops the previous watcher.
#[tauri::command]
pub fn vault_configure(
    app: AppHandle,
    state: State<'_, VaultState>,
    builtin: bool,
    root: Option<String>,
    app_folder: String,
) -> Result<VaultInfo, String> {
    let config = if builtin {
        let dir: PathBuf = app.path().app_data_dir().map_err(err)?.join("vault");
        VaultConfig::open(&dir, "", true)
    } else {
        let root = root.ok_or_else(|| "invalid_path: vault path is empty".to_string())?;
        VaultConfig::open(&PathBuf::from(root), &app_folder, false)
    }
    .map_err(err)?;
    let result = info(&config);
    *state.watcher.lock().map_err(err)? = None;
    *state.config.lock().map_err(err)? = Some(config);
    Ok(result)
}

/// Looks at a folder the user is about to choose without opening it.
#[tauri::command]
pub fn vault_probe(root: String) -> Result<VaultInfo, String> {
    let config = VaultConfig::open(&PathBuf::from(root), "", false).map_err(err)?;
    let mut result = info(&config);
    // A small settings file; anything bigger is not the real thing.
    result.daily_notes_config = config
        .read_text(".obsidian/daily-notes.json")
        .ok()
        .and_then(|read| read.content)
        .filter(|text| text.len() < 64 * 1024);
    Ok(result)
}

#[tauri::command]
pub fn vault_info(state: State<'_, VaultState>) -> Result<VaultInfo, String> {
    Ok(info(&state.config()?))
}

#[tauri::command]
pub fn vault_scan(state: State<'_, VaultState>) -> Result<Vec<FileEntry>, String> {
    state.config()?.scan().map_err(err)
}

#[tauri::command]
pub fn vault_stat(state: State<'_, VaultState>, path: String) -> Result<Option<FileEntry>, String> {
    state.config()?.stat(&path).map_err(err)
}

#[tauri::command]
pub fn vault_read(state: State<'_, VaultState>, path: String) -> Result<ReadResult, String> {
    state.config()?.read_text(&path).map_err(err)
}

#[tauri::command]
pub fn vault_read_many(
    state: State<'_, VaultState>,
    paths: Vec<String>,
) -> Result<Vec<ReadResult>, String> {
    Ok(state.config()?.read_many(&paths))
}

#[tauri::command]
pub fn vault_read_bytes(state: State<'_, VaultState>, path: String) -> Result<Response, String> {
    state
        .config()?
        .read_bytes(&path)
        .map(Response::new)
        .map_err(err)
}

#[tauri::command]
pub fn vault_write(
    state: State<'_, VaultState>,
    path: String,
    content: String,
    expected_mtime: Option<i64>,
) -> Result<WriteResult, String> {
    state
        .config()?
        .write_text(&path, &content, expected_mtime)
        .map_err(err)
}

/// Replaces the text of an existing `.md` file anywhere in the vault. The frontend calls it only
/// after the user confirmed updating links outside the app folder.
#[tauri::command]
pub fn vault_rewrite_external(
    state: State<'_, VaultState>,
    path: String,
    content: String,
    expected_mtime: Option<i64>,
) -> Result<WriteResult, String> {
    state
        .config()?
        .rewrite_existing_text(&path, &content, expected_mtime)
        .map_err(err)
}

/// Writes a binary file (an attachment). The body is the raw bytes and the target path travels
/// percent-encoded in the `x-vault-path` header.
#[tauri::command]
pub fn vault_write_bytes(
    state: State<'_, VaultState>,
    request: Request<'_>,
) -> Result<WriteResult, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected a binary body".into());
    };
    let header = request
        .headers()
        .get("x-vault-path")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| "invalid_path: missing path header".to_string())?;
    let path = percent_encoding::percent_decode_str(header)
        .decode_utf8()
        .map_err(err)?
        .to_string();
    state.config()?.write_bytes(&path, bytes).map_err(err)
}

#[tauri::command]
pub fn vault_mkdir(state: State<'_, VaultState>, path: String) -> Result<(), String> {
    state.config()?.mkdir(&path).map_err(err)
}

#[tauri::command]
pub fn vault_rename(state: State<'_, VaultState>, from: String, to: String) -> Result<(), String> {
    state.config()?.rename(&from, &to).map_err(err)
}

/// Moves to the app folder's `.trash`; returns the trash path.
#[tauri::command]
pub fn vault_trash(state: State<'_, VaultState>, path: String) -> Result<String, String> {
    state.config()?.trash(&path).map_err(err)
}

#[tauri::command]
pub fn vault_list_trash(state: State<'_, VaultState>) -> Result<Vec<FileEntry>, String> {
    state.config()?.list_trash().map_err(err)
}

/// Shows the file in Explorer.
#[tauri::command]
pub fn vault_reveal(
    app: AppHandle,
    state: State<'_, VaultState>,
    path: String,
) -> Result<(), String> {
    let abs = state.config()?.existing_abs(&path).map_err(err)?;
    app.opener().reveal_item_in_dir(abs).map_err(err)
}

/// Opens the file (or the vault folder when `path` is empty) in the default application.
#[tauri::command]
pub fn vault_open_external(
    app: AppHandle,
    state: State<'_, VaultState>,
    path: String,
) -> Result<(), String> {
    let config = state.config()?;
    let abs = if path.is_empty() {
        config.root.clone()
    } else {
        config.existing_abs(&path).map_err(err)?
    };
    app.opener()
        .open_path(abs.display().to_string(), None::<&str>)
        .map_err(err)
}

#[tauri::command]
pub fn vault_watch_start(app: AppHandle, state: State<'_, VaultState>) -> Result<(), String> {
    let config = state.config()?;
    let watcher = VaultWatcher::start(app, &config).map_err(err)?;
    *state.watcher.lock().map_err(err)? = Some(watcher);
    Ok(())
}

#[tauri::command]
pub fn vault_watch_stop(state: State<'_, VaultState>) -> Result<(), String> {
    *state.watcher.lock().map_err(err)? = None;
    Ok(())
}
