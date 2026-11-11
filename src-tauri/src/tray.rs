//! System tray icon and menu (docs/features/notifications-tray-hotkeys.md "Tray").
//!
//! Menu: Открыть · Быстрая задача… · Начать фокус · Пауза уведомлений (1 ч / до утра /
//! возобновить) · Выход. Labels start in the default UI language and are replaced by the
//! frontend through `set_tray_labels` as soon as i18n is ready (no user-facing text is
//! hard-wired). Items whose work lives in TypeScript (focus, pause) are forwarded to the main
//! window as a `tray-action` event.

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::quick_add;
use crate::window::{show_main_window, toggle_main_window, MAIN_WINDOW};

const TRAY_ID: &str = "main";
const ID_OPEN: &str = "open";
const ID_QUICK_ADD: &str = "quick_add";
const ID_FOCUS: &str = "focus";
const ID_PAUSE_HOUR: &str = "pause_hour";
const ID_PAUSE_MORNING: &str = "pause_morning";
const ID_RESUME: &str = "resume";
const ID_QUIT: &str = "quit";

/// Event the main window listens to for tray items handled in TypeScript.
pub const TRAY_ACTION_EVENT: &str = "tray-action";

/// The text of every tray item (all translated by the frontend).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayLabels {
    pub open: String,
    pub quick_add: String,
    pub focus: String,
    pub pause: String,
    pub pause_hour: String,
    pub pause_morning: String,
    pub resume: String,
    pub quit: String,
    pub tooltip: String,
}

impl Default for TrayLabels {
    // Startup defaults (Russian is the default UI language).
    fn default() -> Self {
        Self {
            open: "Открыть".into(),
            quick_add: "Быстрая задача…".into(),
            focus: "Начать фокус".into(),
            pause: "Пауза уведомлений".into(),
            pause_hour: "На 1 час".into(),
            pause_morning: "До утра".into(),
            resume: "Возобновить".into(),
            quit: "Выход".into(),
            tooltip: "LifeLikeGame".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct TrayActionPayload {
    pub action: &'static str,
}

/// Kept in managed state so labels can be changed after startup.
pub struct TrayHandles {
    tray: TrayIcon<Wry>,
    open: MenuItem<Wry>,
    quick_add: MenuItem<Wry>,
    focus: MenuItem<Wry>,
    pause: Submenu<Wry>,
    pause_hour: MenuItem<Wry>,
    pause_morning: MenuItem<Wry>,
    resume: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

/// Which frontend action a menu id stands for (`None`: handled in Rust or unknown).
pub fn forwarded_action(id: &str) -> Option<&'static str> {
    match id {
        ID_FOCUS => Some("focus"),
        ID_PAUSE_HOUR => Some("pause_hour"),
        ID_PAUSE_MORNING => Some("pause_morning"),
        ID_RESUME => Some("resume"),
        _ => None,
    }
}

fn forward(app: &AppHandle, action: &'static str) {
    if let Err(error) = app.emit_to(MAIN_WINDOW, TRAY_ACTION_EVENT, TrayActionPayload { action }) {
        log::warn!("could not forward the tray action {action}: {error}");
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let labels = TrayLabels::default();
    let open = MenuItem::with_id(app, ID_OPEN, &labels.open, true, None::<&str>)?;
    let quick_add = MenuItem::with_id(app, ID_QUICK_ADD, &labels.quick_add, true, None::<&str>)?;
    let focus = MenuItem::with_id(app, ID_FOCUS, &labels.focus, true, None::<&str>)?;
    let pause_hour = MenuItem::with_id(app, ID_PAUSE_HOUR, &labels.pause_hour, true, None::<&str>)?;
    let pause_morning = MenuItem::with_id(
        app,
        ID_PAUSE_MORNING,
        &labels.pause_morning,
        true,
        None::<&str>,
    )?;
    let resume = MenuItem::with_id(app, ID_RESUME, &labels.resume, true, None::<&str>)?;
    let pause = Submenu::with_items(
        app,
        &labels.pause,
        true,
        &[&pause_hour, &pause_morning, &resume],
    )?;
    let quit = MenuItem::with_id(app, ID_QUIT, &labels.quit, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let separator2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &open,
            &quick_add,
            &focus,
            &separator,
            &pause,
            &separator2,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip(&labels.tooltip)
        // Left click toggles the window; the menu belongs to the right click.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            match id {
                ID_OPEN => show_main_window(app),
                ID_QUICK_ADD => quick_add::show(app),
                ID_QUIT => app.exit(0),
                other => {
                    if let Some(action) = forwarded_action(other) {
                        forward(app, action);
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let tray = builder.build(app)?;
    app.manage(TrayHandles {
        tray,
        open,
        quick_add,
        focus,
        pause,
        pause_hour,
        pause_morning,
        resume,
        quit,
    });
    Ok(())
}

pub fn set_labels(app: &AppHandle, labels: &TrayLabels) -> tauri::Result<()> {
    let handles = app.state::<TrayHandles>();
    handles.open.set_text(&labels.open)?;
    handles.quick_add.set_text(&labels.quick_add)?;
    handles.focus.set_text(&labels.focus)?;
    handles.pause.set_text(&labels.pause)?;
    handles.pause_hour.set_text(&labels.pause_hour)?;
    handles.pause_morning.set_text(&labels.pause_morning)?;
    handles.resume.set_text(&labels.resume)?;
    handles.quit.set_text(&labels.quit)?;
    handles.tray.set_tooltip(Some(&labels.tooltip))?;
    Ok(())
}

/// The tooltip alone ("LifeLikeGame — 3 задачи осталось", the focus minutes left…).
pub fn set_tooltip(app: &AppHandle, tooltip: &str) -> tauri::Result<()> {
    app.state::<TrayHandles>().tray.set_tooltip(Some(tooltip))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_frontend_items_are_forwarded() {
        assert_eq!(forwarded_action(ID_FOCUS), Some("focus"));
        assert_eq!(forwarded_action(ID_PAUSE_HOUR), Some("pause_hour"));
        assert_eq!(forwarded_action(ID_PAUSE_MORNING), Some("pause_morning"));
        assert_eq!(forwarded_action(ID_RESUME), Some("resume"));
        assert_eq!(forwarded_action(ID_OPEN), None);
        assert_eq!(forwarded_action(ID_QUICK_ADD), None);
        assert_eq!(forwarded_action(ID_QUIT), None);
        assert_eq!(forwarded_action("nope"), None);
    }

    #[test]
    fn default_labels_are_russian() {
        let labels = TrayLabels::default();
        assert_eq!(labels.open, "Открыть");
        assert_eq!(labels.quit, "Выход");
    }
}
