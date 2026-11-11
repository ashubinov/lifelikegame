//! The global Quick Add window (docs/features/notifications-tray-hotkeys.md "Global hotkeys"):
//! a small frameless always-on-top window with its own page (`quick-add.html`). It is created
//! the first time it is needed and hidden (not closed) afterwards, so the next open is instant.
//! The page parses the text and hands it to the main window, which creates the task.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const QUICK_ADD_WINDOW: &str = "quick-add";
const WIDTH: f64 = 600.0;
const HEIGHT: f64 = 132.0;

/// Shows (creating if needed) and focuses the Quick Add window.
pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK_ADD_WINDOW) {
        let _ = window.center();
        let _ = window.show();
        let _ = window.set_focus();
        // The page selects its field again when it gets focus.
        return;
    }
    let built = WebviewWindowBuilder::new(
        app,
        QUICK_ADD_WINDOW,
        WebviewUrl::App("quick-add.html".into()),
    )
    .title("LifeLikeGame")
    .inner_size(WIDTH, HEIGHT)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .decorations(false)
    .transparent(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .center()
    .focused(true)
    .visible(true)
    .build();
    if let Err(error) = built {
        log::error!("could not open the quick-add window: {error}");
    }
}

/// Shows the window, or hides it when it is already on screen (the shortcut toggles it).
pub fn toggle(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK_ADD_WINDOW) {
        if window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false) {
            let _ = window.hide();
            return;
        }
    }
    show(app);
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK_ADD_WINDOW) {
        let _ = window.hide();
    }
}
