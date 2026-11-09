//! Window / tray / lifecycle commands called from `src/services/window.ts`.

use tauri::{AppHandle, State};

use crate::state::AppState;
use crate::{tray, window};

/// Keeps the Rust close handler in sync with the `general.minimize_to_tray` setting.
#[tauri::command]
pub fn set_minimize_to_tray(enabled: bool, state: State<'_, AppState>) {
    state.set_minimize_to_tray(enabled);
}

/// Called by the frontend once the first frame is painted. The window is created
/// hidden to avoid a white flash, so this is what reveals it (unless the app was
/// launched with `--minimized`).
#[tauri::command]
pub fn app_ready(app: AppHandle, state: State<'_, AppState>) {
    if !state.started_minimized() {
        window::show_main_window(&app);
    }
}

/// Replaces the tray menu/tooltip text (after the UI language is known or changes).
#[tauri::command]
pub fn set_tray_labels(
    app: AppHandle,
    open: String,
    quit: String,
    tooltip: String,
) -> Result<(), String> {
    tray::set_labels(&app, &open, &quit, &tooltip).map_err(|error| error.to_string())
}

/// The connection string of the database this run uses: the real one, or the file named by the
/// `LLG_DB` environment variable (`pnpm seed:demo` demo data).
#[tauri::command]
pub fn db_url() -> String {
    crate::migrations::db_url()
}
