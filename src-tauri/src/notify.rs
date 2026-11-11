//! Windows toast notifications with click and button callbacks
//! (docs/features/notifications-tray-hotkeys.md "Notifications").
//!
//! The frontend scheduler decides *what* to show and *when*; this module only shows it. A click
//! on the toast focuses the main window and sends `notification-action` with the reminder id, so
//! the frontend can navigate to the deep link. A button (snooze 10 min / 1 h / tomorrow) sends
//! the same event with its action and leaves the window alone.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
#[cfg(windows)]
use tauri::{Emitter, Manager};

pub const NOTIFICATION_ACTION_EVENT: &str = "notification-action";

#[derive(Debug, Clone, Deserialize)]
pub struct NotifyButton {
    pub label: String,
    pub action: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct NotificationActionPayload {
    pub id: String,
    /// `None` for a click on the toast body.
    pub action: Option<String>,
}

/// Turns the toast's activation argument into the event payload. The body click has no
/// argument (or the reserved `open`).
pub fn activation_payload(id: &str, argument: Option<String>) -> NotificationActionPayload {
    let action = argument.filter(|value| !value.is_empty() && value != "open");
    NotificationActionPayload {
        id: id.to_string(),
        action,
    }
}

/// Toast text is limited by Windows; very long titles are cut on a character boundary.
pub fn clip(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut clipped: String = text.chars().take(max_chars.saturating_sub(1)).collect();
    clipped.push('…');
    clipped
}

#[cfg(windows)]
pub fn show(
    app: &AppHandle,
    id: String,
    title: &str,
    body: &str,
    buttons: &[NotifyButton],
) -> Result<(), String> {
    use tauri_winrt_notification::{Duration, Toast};

    // An installed app has its identifier registered as the AppUserModelID by the installer;
    // a dev build borrows PowerShell's, as tauri-plugin-notification does.
    let app_id = if tauri::is_dev() {
        Toast::POWERSHELL_APP_ID.to_string()
    } else {
        app.config().identifier.clone()
    };
    let mut toast = Toast::new(&app_id)
        .title(&clip(title, 120))
        .text1(&clip(body, 240))
        .duration(Duration::Short);
    for button in buttons.iter().take(3) {
        toast = toast.add_button(&clip(&button.label, 40), &button.action);
    }
    let handle = app.clone();
    toast
        .on_activated(move |argument| {
            let payload = activation_payload(&id, argument);
            if payload.action.is_none() {
                crate::window::show_main_window(&handle);
            }
            if let Some(window) = handle.get_webview_window(crate::window::MAIN_WINDOW) {
                let _ = window.emit(NOTIFICATION_ACTION_EVENT, payload);
            }
            Ok(())
        })
        .show()
        .map_err(|error| error.to_string())
}

#[cfg(not(windows))]
pub fn show(
    _app: &AppHandle,
    _id: String,
    title: &str,
    _body: &str,
    _buttons: &[NotifyButton],
) -> Result<(), String> {
    log::info!("notification (not shown on this platform): {title}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn body_click_has_no_action() {
        assert_eq!(activation_payload("r1", None).action, None);
        assert_eq!(activation_payload("r1", Some(String::new())).action, None);
        assert_eq!(activation_payload("r1", Some("open".into())).action, None);
        assert_eq!(
            activation_payload("r1", Some("snooze:10".into())),
            NotificationActionPayload {
                id: "r1".into(),
                action: Some("snooze:10".into())
            }
        );
    }

    #[test]
    fn clips_on_character_boundaries() {
        assert_eq!(clip("короткий", 20), "короткий");
        assert_eq!(clip("длинный текст", 5), "длин…");
    }
}
