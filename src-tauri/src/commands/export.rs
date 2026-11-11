//! Saving a text export (the "Export CSV" menu of the Stats charts, the JSON export of
//! Settings → Data).
//!
//! The save dialog is opened HERE, in Rust, and the file is written to the place the user picked in
//! it. The frontend only sends a suggested file name and the text, never a path, so a compromised
//! webview cannot write anywhere on its own — the same rule as the avatar and vault commands.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// A CSV of a couple of years of daily data is far below this.
const MAX_EXPORT_BYTES: usize = 32 * 1024 * 1024;
/// The JSON export holds every table (years of notes metadata, the XP ledger, AI chats).
const MAX_JSON_EXPORT_BYTES: usize = 256 * 1024 * 1024;
const EXPORT_EXTENSION: &str = "csv";
const JSON_EXTENSION: &str = "json";

/// A bare file name of letters (any script), digits and `-_. ()` ending in `.csv`.
fn is_safe_name(name: &str) -> bool {
    is_safe_name_with(name, EXPORT_EXTENSION)
}

fn is_safe_name_with(name: &str, extension: &str) -> bool {
    if name.is_empty() || name.chars().count() > 120 || name.starts_with('.') {
        return false;
    }
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    ext.eq_ignore_ascii_case(extension)
        && !stem.is_empty()
        && stem
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' ' | '(' | ')'))
}

/// The chosen path with the `.csv` extension the filter promised.
fn with_csv_extension(path: PathBuf) -> PathBuf {
    with_extension(path, EXPORT_EXTENSION)
}

fn with_extension(path: PathBuf, extension: &str) -> PathBuf {
    let has = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case(extension));
    if has {
        path
    } else {
        let mut name = path
            .file_name()
            .map_or_else(Default::default, |n| n.to_os_string());
        name.push(".");
        name.push(extension);
        path.with_file_name(name)
    }
}

/// Writes through a temporary sibling and renames it, so a failure never leaves half a file.
fn write_atomic(path: &Path, contents: &str) -> std::io::Result<()> {
    let mut temp = path.as_os_str().to_os_string();
    temp.push(".part");
    let temp = PathBuf::from(temp);
    fs::write(&temp, contents)?;
    fs::rename(&temp, path).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })
}

/// Asks where to save, then writes `contents` there. Returns the saved path, or `None` when the
/// user cancelled the dialog.
#[tauri::command]
pub async fn export_text_file(
    app: AppHandle,
    default_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    if !is_safe_name(&default_name) {
        return Err("unsupported file name".into());
    }
    if contents.len() > MAX_EXPORT_BYTES {
        return Err("the export is too large".into());
    }
    let picked = app
        .dialog()
        .file()
        .add_filter("CSV", &[EXPORT_EXTENSION])
        .set_file_name(&default_name)
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = with_csv_extension(picked.into_path().map_err(|e| e.to_string())?);
    write_atomic(&path, &contents).map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}

/// The JSON export of Settings → Data: asks where to save, then writes the text there.
#[tauri::command]
pub async fn export_json_file(
    app: AppHandle,
    default_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    if !is_safe_name_with(&default_name, JSON_EXTENSION) {
        return Err("unsupported file name".into());
    }
    if contents.len() > MAX_JSON_EXPORT_BYTES {
        return Err("the export is too large".into());
    }
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON", &[JSON_EXTENSION])
        .set_file_name(&default_name)
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = with_extension(picked.into_path().map_err(|e| e.to_string())?, JSON_EXTENSION);
    write_atomic(&path, &contents).map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_generated_names() {
        assert!(is_safe_name("xp-over-time_2026-10-11_2026-11-09.csv"));
        assert!(is_safe_name("Привычки (30 дней).CSV"));
    }

    #[test]
    fn rejects_paths_and_other_extensions() {
        for name in [
            "",
            ".csv",
            "a.exe",
            "a.csv.exe",
            "../a.csv",
            "a/b.csv",
            "a\\b.csv",
            "C:a.csv",
            "a:b.csv",
            "a*.csv",
            "csv",
        ] {
            assert!(!is_safe_name(name), "{name:?} must be rejected");
        }
    }

    #[test]
    fn json_names_need_the_json_extension() {
        assert!(is_safe_name_with("lifelikegame-export-2026-11-11.json", "json"));
        assert!(!is_safe_name_with("export.csv", "json"));
        assert!(!is_safe_name_with("../export.json", "json"));
    }

    #[test]
    fn forces_the_csv_extension() {
        assert_eq!(
            with_csv_extension(PathBuf::from("C:/x/report")),
            PathBuf::from("C:/x/report.csv")
        );
        assert_eq!(
            with_csv_extension(PathBuf::from("C:/x/report.CSV")),
            PathBuf::from("C:/x/report.CSV")
        );
        assert_eq!(
            with_csv_extension(PathBuf::from("C:/x/report.txt")),
            PathBuf::from("C:/x/report.txt.csv")
        );
    }

    #[test]
    fn writes_the_whole_file_and_leaves_no_temp() {
        let dir = std::env::temp_dir().join(format!("llg-export-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.csv");
        write_atomic(&path, "x;y\r\n1;2\r\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "x;y\r\n1;2\r\n");
        assert!(!dir.join("a.csv.part").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
