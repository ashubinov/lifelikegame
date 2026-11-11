//! The user's own ambient sounds for focus mode (docs/features/reviews-journal-focus.md).
//!
//! Same rules as avatars: the frontend reads the picked file itself (a file input) and sends the
//! bytes; this module stores them in `<appData>/assets/sounds/` and hands them back by a bare,
//! validated file name. No path ever comes from the frontend.

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

const MAX_SOUND_BYTES: usize = 40 * 1024 * 1024;
const ALLOWED_EXTENSIONS: [&str; 7] = ["mp3", "ogg", "oga", "wav", "m4a", "flac", "opus"];

fn sounds_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(base.join("assets").join("sounds"))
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

/// Stores the request body as a new sound and returns its file name. The extension comes from
/// the `x-sound-ext` header.
#[tauri::command]
pub fn sound_save(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected a binary body".into());
    };
    if bytes.is_empty() || bytes.len() > MAX_SOUND_BYTES {
        return Err("the file is empty or too large".into());
    }
    let ext = request
        .headers()
        .get("x-sound-ext")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return Err("unsupported audio type".into());
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let name = format!("sound-{millis}.{ext}");
    let dir = sounds_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

#[tauri::command]
pub fn sound_read(app: AppHandle, name: String) -> Result<Response, String> {
    if !is_safe_name(&name) {
        return Err("invalid file name".into());
    }
    let bytes = fs::read(sounds_dir(&app)?.join(name)).map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn sound_delete(app: AppHandle, name: String) -> Result<(), String> {
    if !is_safe_name(&name) {
        return Err("invalid file name".into());
    }
    match fs::remove_file(sounds_dir(&app)?.join(name)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_bare_audio_names() {
        assert!(is_safe_name("sound-1731300000000.mp3"));
        assert!(is_safe_name("rain_2.ogg"));
        assert!(!is_safe_name("../secret.mp3"));
        assert!(!is_safe_name("a/b.mp3"));
        assert!(!is_safe_name("sound.exe"));
        assert!(!is_safe_name(".mp3"));
        assert!(!is_safe_name("звук.mp3"));
        assert!(!is_safe_name(""));
    }
}
