//! Main-window helpers shared by the tray, single-instance handler and commands.

use tauri::{AppHandle, Manager};

use crate::state::AppState;

pub const MAIN_WINDOW: &str = "main";

/// Shows, un-minimizes and focuses the main window.
pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        app.state::<AppState>().mark_window_shown();
    }
}

/// Whether `app_ready` reveals the window: always on a normal start; after an autostart
/// (`--minimized`) only when the user turned `general.start_minimized` off.
pub fn should_show_on_ready(launched_minimized: bool, start_minimized: Option<bool>) -> bool {
    !launched_minimized || start_minimized == Some(false)
}

#[derive(Debug, PartialEq, Eq)]
pub enum TrayClickAction {
    Hide,
    Show,
}

/// What a left click on the tray icon should do. (The click itself steals focus from
/// the window, so focus is deliberately not part of the decision.)
pub fn tray_click_action(visible: bool, minimized: bool) -> TrayClickAction {
    if visible && !minimized {
        TrayClickAction::Hide
    } else {
        TrayClickAction::Show
    }
}

/// Left click on the tray icon: hide the window if it is on screen, otherwise show it.
pub fn toggle_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let visible = window.is_visible().unwrap_or(false);
    let minimized = window.is_minimized().unwrap_or(false);
    match tray_click_action(visible, minimized) {
        TrayClickAction::Hide => {
            let _ = window.hide();
        }
        TrayClickAction::Show => show_main_window(app),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autostart_stays_in_the_tray_unless_start_minimized_is_off() {
        assert!(should_show_on_ready(false, None));
        assert!(should_show_on_ready(false, Some(true)));
        assert!(!should_show_on_ready(true, None));
        assert!(!should_show_on_ready(true, Some(true)));
        assert!(should_show_on_ready(true, Some(false)));
    }

    #[test]
    fn visible_window_is_hidden_by_a_tray_click() {
        assert_eq!(tray_click_action(true, false), TrayClickAction::Hide);
    }

    #[test]
    fn hidden_or_minimized_window_is_shown_by_a_tray_click() {
        assert_eq!(tray_click_action(false, false), TrayClickAction::Show);
        assert_eq!(tray_click_action(true, true), TrayClickAction::Show);
        assert_eq!(tray_click_action(false, true), TrayClickAction::Show);
    }
}
