//! Background images and videos (docs/03-design-system.md §8 "Image" / "Video").
//!
//! Same rules as avatars and sounds: the frontend reads the picked file itself and sends the
//! bytes; they are stored in `<appData>/assets/backgrounds/` and handed back by a bare, validated
//! file name. No path ever comes from the frontend.

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

const MAX_BACKGROUND_BYTES: usize = 120 * 1024 * 1024;
const ALLOWED_EXTENSIONS: [&str; 7] = ["png", "jpg", "jpeg", "webp", "avif", "mp4", "webm"];

fn backgrounds_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(base.join("assets").join("backgrounds"))
}

/// A bare file name made of ASCII letters, digits, `-`, `_` and one allowed extension.
pub fn is_safe_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 64 || name.starts_with('.') {
        return false;
    }
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    !stem.is_empty()
        && ALLOWED_EXTENSIONS.contains(&ext)
        && stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Stores the request body as a new background and returns its file name. The extension comes
/// from the `x-background-ext` header.
#[tauri::command]
pub fn background_save(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected a binary body".into());
    };
    if bytes.is_empty() || bytes.len() > MAX_BACKGROUND_BYTES {
        return Err("the file is empty or too large".into());
    }
    let ext = request
        .headers()
        .get("x-background-ext")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return Err("unsupported file type".into());
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let name = format!("background-{millis}.{ext}");
    let dir = backgrounds_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

#[tauri::command]
pub fn background_read(app: AppHandle, name: String) -> Result<Response, String> {
    if !is_safe_name(&name) {
        return Err("invalid file name".into());
    }
    let bytes = fs::read(backgrounds_dir(&app)?.join(name)).map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn background_delete(app: AppHandle, name: String) -> Result<(), String> {
    if !is_safe_name(&name) {
        return Err("invalid file name".into());
    }
    match fs::remove_file(backgrounds_dir(&app)?.join(name)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_bare_media_names() {
        assert!(is_safe_name("background-1731300000000.webp"));
        assert!(is_safe_name("loop_2.webm"));
        assert!(!is_safe_name("../secret.png"));
        assert!(!is_safe_name("a\\b.png"));
        assert!(!is_safe_name("bg.exe"));
        assert!(!is_safe_name("bg.svg"));
        assert!(!is_safe_name(".png"));
        assert!(!is_safe_name("фон.png"));
    }
}
