//! Settings → Data / Privacy commands: backups, restore, JSON export/import files, the data and
//! log folders (docs/features/settings.md, docs/build-release.md).
//!
//! The frontend never hands this module a path to write to: backup archives go to the default
//! `backups/` folder or to the folder the user picked in a dialog opened here (stored as the
//! `backup.folder` setting and re-validated on every call), and a restore reads only the file the
//! user picked in a dialog or one of the listed backups.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::data::{self, BackupEntry, BackupKind, Manifest, RestoreReport, ZipInputs};
use crate::migrations;

use super::vault::VaultState;

const MAX_JSON_BYTES: u64 = 256 * 1024 * 1024;

/// The archive the user looked at last (`backup_inspect`), restored by `backup_restore`.
#[derive(Default)]
pub struct DataState {
    inspected: Mutex<Option<PathBuf>>,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// (days since 1970-01-01) → (year, month, day), Howard Hinnant's `civil_from_days`.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = u32::try_from(doy - (153 * mp + 2) / 5 + 1).unwrap_or(1);
    let month = u32::try_from(if mp < 10 { mp + 3 } else { mp - 9 }).unwrap_or(1);
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// (`YYYYMMDD-HHMMSS`, ISO-8601) of the current UTC time.
pub fn utc_stamp() -> (String, String) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(0));
    let (y, mo, d) = civil_from_days(secs.div_euclid(86_400));
    let rem = secs.rem_euclid(86_400);
    let (h, mi, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    (
        format!("{y:04}{mo:02}{d:02}-{h:02}{mi:02}{s:02}"),
        format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z"),
    )
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(err)
}

/// `tauri-plugin-sql` keeps the database in the config dir (the same folder on Windows).
fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(err)?
        .join(migrations::db_file()))
}

fn default_backups_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("backups"))
}

/// The folder from the `backup.folder` setting when it is a usable absolute folder, else the
/// default one.
fn backups_dir(app: &AppHandle, folder: Option<&str>) -> Result<PathBuf, String> {
    match folder {
        Some(raw) if !raw.trim().is_empty() => {
            let path = PathBuf::from(raw);
            if path.is_absolute() && path.is_dir() {
                Ok(path)
            } else {
                Err("backup_folder_missing".into())
            }
        }
        _ => default_backups_dir(app),
    }
}

/// The note folder a backup copies: the whole built-in vault, or only the app folder inside an
/// Obsidian vault (the rest of the vault is the user's and Obsidian's business).
fn vault_source(app: &AppHandle, state: &VaultState) -> Option<(PathBuf, bool)> {
    let (root, prefix) = state.backup_source()?;
    let builtin = data_dir(app).ok().is_some_and(|dir| dir.join("vault") == root);
    let folder = if prefix.is_empty() {
        root
    } else {
        root.join(prefix)
    };
    folder.is_dir().then_some((folder, builtin))
}

async fn create_backup(
    app: &AppHandle,
    vault: Option<(PathBuf, bool)>,
    target: PathBuf,
    kind: BackupKind,
) -> Result<BackupEntry, String> {
    let (stamp, created_at) = utc_stamp();
    let snapshot_dir = data_dir(app)?.join("backups").join(".staging");
    fs::create_dir_all(&snapshot_dir).map_err(err)?;
    let snapshot = snapshot_dir.join(format!("snapshot-{stamp}.db"));
    let (schema_version, counts) = data::snapshot_database(&db_path(app)?, &snapshot).await?;
    let manifest = Manifest {
        format: data::MANIFEST_FORMAT,
        app: "LifeLikeGame".into(),
        app_version: app.package_info().version.to_string(),
        schema_version,
        created_at,
        kind,
        includes_vault: vault.is_some(),
        vault_builtin: vault.as_ref().is_some_and(|(_, builtin)| *builtin),
        counts,
    };
    let assets = data_dir(app)?.join("assets");
    let written = tauri::async_runtime::spawn_blocking(move || {
        let result = data::write_backup_zip(
            &target,
            &ZipInputs {
                db_snapshot: &snapshot,
                assets_dir: Some(&assets),
                vault_dir: vault.as_ref().map(|(dir, _)| dir.as_path()),
                manifest: &manifest,
            },
        );
        let _ = fs::remove_file(&snapshot);
        result.map(|()| target)
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    let meta = fs::metadata(&written).map_err(err)?;
    Ok(BackupEntry {
        name: written
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default(),
        size: meta.len(),
        modified: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(0)),
        kind,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataPaths {
    pub data_dir: String,
    pub backups_dir: String,
    pub logs_dir: String,
    pub app_version: String,
    pub schema_version: i64,
}

/// Display-only paths and versions for Settings → Data / About.
#[tauri::command]
pub fn data_paths(app: AppHandle, folder: Option<String>) -> Result<DataPaths, String> {
    let dir = data_dir(&app)?;
    let backups = backups_dir(&app, folder.as_deref()).or_else(|_| default_backups_dir(&app))?;
    Ok(DataPaths {
        data_dir: dir.display().to_string(),
        backups_dir: backups.display().to_string(),
        logs_dir: dir.join("logs").display().to_string(),
        app_version: app.package_info().version.to_string(),
        schema_version: migrations::latest_version(),
    })
}

/// Makes a backup archive in the backups folder (auto / manual / safety).
#[tauri::command]
pub async fn backup_create(
    app: AppHandle,
    vault: State<'_, VaultState>,
    folder: Option<String>,
    kind: BackupKind,
    include_vault: bool,
) -> Result<BackupEntry, String> {
    let dir = backups_dir(&app, folder.as_deref())?;
    fs::create_dir_all(&dir).map_err(err)?;
    let (stamp, _) = utc_stamp();
    let target = dir.join(data::backup_file_name(&stamp, kind));
    let source = if include_vault {
        vault_source(&app, &vault)
    } else {
        None
    };
    create_backup(&app, source, target, kind).await
}

#[tauri::command]
pub fn backup_list(app: AppHandle, folder: Option<String>) -> Result<Vec<BackupEntry>, String> {
    data::list_backups(&backups_dir(&app, folder.as_deref())?).map_err(err)
}

/// Keeps the newest `keep` automatic backups.
#[tauri::command]
pub fn backup_prune(app: AppHandle, folder: Option<String>, keep: usize) -> Result<usize, String> {
    data::prune_backups(&backups_dir(&app, folder.as_deref())?, keep.max(1)).map_err(err)
}

/// "Экспорт резервной копии…": asks where to save, then writes a manual backup there.
#[tauri::command]
pub async fn backup_export(
    app: AppHandle,
    vault: State<'_, VaultState>,
    include_vault: bool,
) -> Result<Option<String>, String> {
    let (stamp, _) = utc_stamp();
    let picked = app
        .dialog()
        .file()
        .add_filter("ZIP", &["zip"])
        .set_file_name(data::backup_file_name(&stamp, BackupKind::Manual))
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let mut path = picked.into_path().map_err(err)?;
    if path.extension().and_then(|e| e.to_str()) != Some("zip") {
        path.set_extension("zip");
    }
    let source = if include_vault {
        vault_source(&app, &vault)
    } else {
        None
    };
    create_backup(&app, source, path.clone(), BackupKind::Manual).await?;
    Ok(Some(path.display().to_string()))
}

/// Folder picker for `backup.folder`.
#[tauri::command]
pub fn backup_pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    let picked = app.dialog().file().blocking_pick_folder();
    match picked {
        Some(path) => Ok(Some(path.into_path().map_err(err)?.display().to_string())),
        None => Ok(None),
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum InspectSource {
    /// Ask with a file dialog.
    Dialog,
    /// One of the archives listed by `backup_list`.
    Listed {
        folder: Option<String>,
        name: String,
    },
}

/// Reads the manifest of an archive (the restore preview) and remembers the file for
/// `backup_restore`. `None` = the dialog was cancelled.
#[tauri::command]
pub fn backup_inspect(
    app: AppHandle,
    state: State<'_, DataState>,
    source: InspectSource,
) -> Result<Option<Manifest>, String> {
    let path = match source {
        InspectSource::Dialog => {
            let picked = app
                .dialog()
                .file()
                .add_filter("ZIP", &["zip"])
                .blocking_pick_file();
            match picked {
                Some(file) => file.into_path().map_err(err)?,
                None => return Ok(None),
            }
        }
        InspectSource::Listed { folder, name } => {
            if data::parse_backup_name(&name).is_none() {
                return Err("not_a_backup".into());
            }
            backups_dir(&app, folder.as_deref())?.join(name)
        }
    };
    let manifest = data::read_manifest(&path)?;
    data::check_schema(&manifest, migrations::latest_version())?;
    *state.inspected.lock().map_err(err)? = Some(path);
    Ok(Some(manifest))
}

/// Restores the inspected archive: a safety backup of the current data first, then the archive
/// is unpacked next to the data and the app restarts to swap the files in.
#[tauri::command]
pub async fn backup_restore(
    app: AppHandle,
    state: State<'_, DataState>,
    vault: State<'_, VaultState>,
    folder: Option<String>,
) -> Result<(), String> {
    let path = state
        .inspected
        .lock()
        .map_err(err)?
        .clone()
        .ok_or_else(|| "nothing_inspected".to_string())?;

    // Safety copy into the backups folder (the default one when the chosen folder is gone).
    let dir = backups_dir(&app, folder.as_deref()).or_else(|_| default_backups_dir(&app))?;
    fs::create_dir_all(&dir).map_err(err)?;
    let (stamp, _) = utc_stamp();
    let safety = dir.join(data::backup_file_name(&stamp, BackupKind::Safety));
    create_backup(&app, vault_source(&app, &vault), safety, BackupKind::Safety).await?;

    let data_dir = data_dir(&app)?;
    let latest = migrations::latest_version();
    let staging_dir = data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || data::stage_restore(&path, &staging_dir, latest))
        .await
        .map_err(err)??;
    // The archive's own database must agree with its manifest.
    match data::schema_version_of(&data::staged_db(&data_dir)).await {
        Ok(version) if version >= 1 && version <= latest => {}
        _ => {
            data::discard_pending(&data_dir);
            return Err("not_a_backup".into());
        }
    }
    log::info!("restore staged; restarting to apply it");
    app.restart();
}

/// The report of a restore applied during this start (read once).
#[tauri::command]
pub fn restore_report_take(app: AppHandle) -> Result<Option<RestoreReport>, String> {
    Ok(data::take_restore_report(&data_dir(&app)?))
}

/// "Импорт из JSON": picks a `.json` file and returns its text (validated in TypeScript).
#[tauri::command]
pub fn import_json_pick(app: AppHandle) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(err)?;
    if fs::metadata(&path).map_err(err)?.len() > MAX_JSON_BYTES {
        return Err("too_large".into());
    }
    fs::read_to_string(&path).map(Some).map_err(err)
}

fn open_folder(app: &AppHandle, dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(err)?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(err)
}

/// "Показать папку данных".
#[tauri::command]
pub fn data_folder_open(app: AppHandle) -> Result<(), String> {
    open_folder(&app, &data_dir(&app)?)
}

/// Opens the backups folder (the chosen one or the default).
#[tauri::command]
pub fn backup_folder_open(app: AppHandle, folder: Option<String>) -> Result<(), String> {
    let dir = backups_dir(&app, folder.as_deref()).or_else(|_| default_backups_dir(&app))?;
    open_folder(&app, &dir)
}

#[tauri::command]
pub fn logs_folder_open(app: AppHandle) -> Result<(), String> {
    open_folder(&app, &data_dir(&app)?.join("logs"))
}

/// Deletes old log files and empties the current one; returns how many files were deleted.
#[tauri::command]
pub fn logs_clear(app: AppHandle) -> Result<usize, String> {
    data::clear_logs(&data_dir(&app)?.join("logs"), "lifelikegame.log").map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn civil_dates_are_right() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20_403), (2025, 11, 11));
        assert_eq!(civil_from_days(19_782), (2024, 2, 29));
    }

    #[test]
    fn stamps_have_the_backup_name_shape() {
        let (stamp, iso) = utc_stamp();
        assert_eq!(stamp.len(), 15);
        assert!(data::parse_backup_name(&data::backup_file_name(&stamp, BackupKind::Auto)).is_some());
        assert!(iso.ends_with('Z') && iso.len() == 20);
    }
}
