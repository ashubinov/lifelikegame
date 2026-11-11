//! Window / tray / lifecycle commands called from `src/services/window.ts` and
//! `src/services/system.ts`.

use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

use crate::notify::{self, NotifyButton};
use crate::shortcuts::{self, BindingResult, GlobalBinding};
use crate::state::AppState;
use crate::tray::{self, TrayLabels};
use crate::{quick_add, window};

/// Keeps the Rust close handler in sync with the `general.minimize_to_tray` setting.
#[tauri::command]
pub fn set_minimize_to_tray(enabled: bool, state: State<'_, AppState>) {
    state.set_minimize_to_tray(enabled);
}

/// Called by the frontend once the first frame is painted. The window is created
/// hidden to avoid a white flash, so this is what reveals it — unless the app was
/// launched by autostart (`--minimized`) and `general.start_minimized` is on.
#[tauri::command]
pub fn app_ready(app: AppHandle, state: State<'_, AppState>, start_minimized: Option<bool>) {
    if window::should_show_on_ready(state.started_minimized(), start_minimized) {
        window::show_main_window(&app);
    }
}

/// Replaces the tray menu/tooltip text (after the UI language is known or changes).
#[tauri::command]
pub fn set_tray_labels(app: AppHandle, labels: TrayLabels) -> Result<(), String> {
    tray::set_labels(&app, &labels).map_err(|error| error.to_string())
}

/// Updates the tray tooltip ("LifeLikeGame — 3 задачи осталось", focus minutes left).
#[tauri::command]
pub fn set_tray_tooltip(app: AppHandle, tooltip: String) -> Result<(), String> {
    tray::set_tooltip(&app, &tooltip).map_err(|error| error.to_string())
}

/// The connection string of the database this run uses: the real one, or the file named by the
/// `LLG_DB` environment variable (`pnpm seed:demo` demo data).
#[tauri::command]
pub fn db_url() -> String {
    crate::migrations::db_url()
}

/// Shows a Windows toast; clicks and buttons come back as `notification-action` events.
#[tauri::command]
pub fn notify_show(
    app: AppHandle,
    id: String,
    title: String,
    body: String,
    buttons: Vec<NotifyButton>,
) -> Result<(), String> {
    notify::show(&app, id, &title, &body, &buttons)
}

/// Registers the global shortcuts and reports, per binding, whether it worked.
#[tauri::command]
pub fn global_shortcuts_set(app: AppHandle, bindings: Vec<GlobalBinding>) -> Vec<BindingResult> {
    shortcuts::apply(&app, &bindings)
}

/// Turns "start with Windows" on or off; returns the state the system reports afterwards.
#[tauri::command]
pub fn autostart_set(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let launcher = app.autolaunch();
    let result = if enabled {
        launcher.enable()
    } else {
        launcher.disable()
    };
    result.map_err(|error| error.to_string())?;
    launcher.is_enabled().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn autostart_get(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn quick_add_show(app: AppHandle) {
    quick_add::show(&app);
}

#[tauri::command]
pub fn quick_add_hide(app: AppHandle) {
    quick_add::hide(&app);
}

/// Shows and focuses the main window (e.g. after a notification click handled in TypeScript).
#[tauri::command]
pub fn main_window_show(app: AppHandle) {
    window::show_main_window(&app);
}
