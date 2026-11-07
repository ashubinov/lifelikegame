//! Process-wide state shared between window events, the tray and Tauri commands.

use std::sync::atomic::{AtomicBool, Ordering};

pub struct AppState {
    /// Mirror of the `general.minimize_to_tray` setting. The close handler lives in
    /// Rust so closing works even before the webview has loaded; the frontend keeps
    /// this flag in sync (`set_minimize_to_tray`). Defaults to the setting's default.
    minimize_to_tray: AtomicBool,
    /// Set once the main window has been shown at least once.
    window_shown: AtomicBool,
    /// Launched with `--minimized` (autostart): stay in the tray until asked.
    started_minimized: bool,
}

impl AppState {
    pub fn new(started_minimized: bool) -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(true),
            window_shown: AtomicBool::new(false),
            started_minimized,
        }
    }

    pub fn minimize_to_tray(&self) -> bool {
        self.minimize_to_tray.load(Ordering::Relaxed)
    }

    pub fn set_minimize_to_tray(&self, enabled: bool) {
        self.minimize_to_tray.store(enabled, Ordering::Relaxed);
    }

    pub fn started_minimized(&self) -> bool {
        self.started_minimized
    }

    pub fn mark_window_shown(&self) {
        self.window_shown.store(true, Ordering::Relaxed);
    }

    pub fn window_was_shown(&self) -> bool {
        self.window_shown.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn minimize_to_tray_defaults_to_on_and_can_be_toggled() {
        let state = AppState::new(false);
        assert!(state.minimize_to_tray());
        state.set_minimize_to_tray(false);
        assert!(!state.minimize_to_tray());
        state.set_minimize_to_tray(true);
        assert!(state.minimize_to_tray());
    }

    #[test]
    fn remembers_whether_the_window_was_shown() {
        let state = AppState::new(false);
        assert!(!state.window_was_shown());
        state.mark_window_shown();
        assert!(state.window_was_shown());
    }

    #[test]
    fn exposes_the_started_minimized_flag() {
        assert!(AppState::new(true).started_minimized());
        assert!(!AppState::new(false).started_minimized());
    }
}
