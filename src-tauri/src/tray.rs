//! System tray icon and menu (docs/features/notifications-tray-hotkeys.md "Tray").
//!
//! M0 ships Open and Quit only; Quick add / Focus / Pause notifications arrive with M9.
//! Labels start in the default UI language and are replaced by the frontend through
//! `set_tray_labels` as soon as i18n is ready (no user-facing text is hard-wired).

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::window::{show_main_window, toggle_main_window};

const TRAY_ID: &str = "main";
const ID_OPEN: &str = "open";
const ID_QUIT: &str = "quit";

// Startup defaults (Russian is the default UI language).
const DEFAULT_OPEN: &str = "Открыть";
const DEFAULT_QUIT: &str = "Выход";
const DEFAULT_TOOLTIP: &str = "LifeLikeGame";

/// Kept in managed state so labels can be changed after startup.
pub struct TrayHandles {
    tray: TrayIcon<Wry>,
    open: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, ID_OPEN, DEFAULT_OPEN, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, ID_QUIT, DEFAULT_QUIT, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &separator, &quit])?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip(DEFAULT_TOOLTIP)
        // Left click toggles the window; the menu belongs to the right click.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            ID_OPEN => show_main_window(app),
            ID_QUIT => app.exit(0),
            _ => {}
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
    app.manage(TrayHandles { tray, open, quit });
    Ok(())
}

pub fn set_labels(
    app: &AppHandle,
    open: &str,
    quit: &str,
    tooltip: &str,
) -> tauri::Result<()> {
    let handles = app.state::<TrayHandles>();
    handles.open.set_text(open)?;
    handles.quit.set_text(quit)?;
    handles.tray.set_tooltip(Some(tooltip))?;
    Ok(())
}
