//! Avatar images (docs/features/profile-and-onboarding.md "Avatar").
//!
//! The frontend crops the picture and sends the encoded bytes; this module only stores them in
//! `<appData>/assets/avatars/` and hands them back. It never takes a path from the frontend,
//! only a bare file name that passes `is_safe_name`, so nothing outside that folder is reachable
//! and no file-system plugin or asset-protocol scope is needed.

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

/// A cropped avatar is at most a few hundred KB; an animated GIF may be larger.
const MAX_AVATAR_BYTES: usize = 8 * 1024 * 1024;
const ALLOWED_EXTENSIONS: [&str; 4] = ["webp", "png", "jpg", "gif"];

fn avatars_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(base.join("assets").join("avatars"))
}

/// A bare file name made of ASCII letters, digits, `-`, `_` and one extension we store.
fn is_safe_name(name: &str) -> bool {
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

/// Stores the request body as a new avatar file and returns its file name.
/// The extension comes from the `x-avatar-ext` header.
#[tauri::command]
pub fn avatar_save(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected a binary body".into());
    };
    if bytes.is_empty() || bytes.len() > MAX_AVATAR_BYTES {
        return Err("the image is empty or too large".into());
    }
    let ext = request
        .headers()
        .get("x-avatar-ext")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("webp");
    if !ALLOWED_EXTENSIONS.contains(&ext) {
        return Err("unsupported image type".into());
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let name = format!("avatar-{millis}.{ext}");
    let dir = avatars_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

/// Returns the bytes of a stored avatar.
#[tauri::command]
pub fn avatar_read(app: AppHandle, name: String) -> Result<Response, String> {
    if !is_safe_name(&name) {
        return Err("invalid file name".into());
    }
    let bytes = fs::read(avatars_dir(&app)?.join(name)).map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

/// Deletes a stored avatar (a missing file is not an error).
#[tauri::command]
pub fn avatar_delete(app: AppHandle, name: String) -> Result<(), String> {
    if !is_safe_name(&name) {
        return Err("invalid file name".into());
    }
    match fs::remove_file(avatars_dir(&app)?.join(name)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_generated_names() {
        assert!(is_safe_name("avatar-1731000000000.webp"));
        assert!(is_safe_name("a_b-c.gif"));
    }

    #[test]
    fn rejects_paths_and_odd_names() {
        for name in [
            "",
            ".webp",
            "../secret.webp",
            "a/b.webp",
            "a\\b.webp",
            "a.exe",
            "avatar",
            "avatar.webp.exe",
            "ава.webp",
            ".hidden.webp",
        ] {
            assert!(!is_safe_name(name), "{name:?} must be rejected");
        }
    }
}
