//! Global hotkeys (docs/features/notifications-tray-hotkeys.md "Global hotkeys"): they work while
//! the app is hidden. The frontend owns the bindings (`hotkeys.bindings`) and sends them here;
//! each registration reports success or the reason it failed (usually: another program already
//! owns the shortcut), which the settings page shows.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::{quick_add, window};

#[derive(Debug, Clone, Deserialize)]
pub struct GlobalBinding {
    /// `global.quick_add` or `global.toggle_window`.
    pub id: String,
    /// Tauri accelerator, e.g. `Ctrl+Shift+Space`. Empty = not bound.
    pub accelerator: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct BindingResult {
    pub id: String,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GlobalAction {
    QuickAdd,
    ToggleWindow,
}

pub fn action_for(id: &str) -> Option<GlobalAction> {
    match id {
        "global.quick_add" => Some(GlobalAction::QuickAdd),
        "global.toggle_window" => Some(GlobalAction::ToggleWindow),
        _ => None,
    }
}

fn run(app: &AppHandle, action: GlobalAction) {
    match action {
        GlobalAction::QuickAdd => quick_add::toggle(app),
        GlobalAction::ToggleWindow => window::toggle_main_window(app),
    }
}

/// Replaces every global shortcut with `bindings`.
pub fn apply(app: &AppHandle, bindings: &[GlobalBinding]) -> Vec<BindingResult> {
    let manager = app.global_shortcut();
    if let Err(error) = manager.unregister_all() {
        log::warn!("could not clear the global shortcuts: {error}");
    }
    let mut results = Vec::with_capacity(bindings.len());
    for binding in bindings {
        let Some(action) = action_for(&binding.id) else {
            results.push(BindingResult {
                id: binding.id.clone(),
                ok: false,
                error: Some("unknown action".into()),
            });
            continue;
        };
        if binding.accelerator.trim().is_empty() {
            results.push(BindingResult {
                id: binding.id.clone(),
                ok: true,
                error: None,
            });
            continue;
        }
        let outcome = binding
            .accelerator
            .parse::<Shortcut>()
            .map_err(|error| error.to_string())
            .and_then(|shortcut| {
                manager
                    .on_shortcut(shortcut, move |app, _shortcut, event| {
                        if event.state() == ShortcutState::Pressed {
                            run(app, action);
                        }
                    })
                    .map_err(|error| error.to_string())
            });
        if let Err(error) = &outcome {
            log::warn!(
                "global shortcut {} ({}) failed: {error}",
                binding.id,
                binding.accelerator
            );
        }
        results.push(BindingResult {
            id: binding.id.clone(),
            ok: outcome.is_ok(),
            error: outcome.err(),
        });
    }
    results
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_actions_only() {
        assert_eq!(action_for("global.quick_add"), Some(GlobalAction::QuickAdd));
        assert_eq!(
            action_for("global.toggle_window"),
            Some(GlobalAction::ToggleWindow)
        );
        assert_eq!(action_for("palette.toggle"), None);
    }

    #[test]
    fn accelerators_the_frontend_sends_parse() {
        for accelerator in [
            "Ctrl+Shift+Space",
            "Ctrl+Shift+L",
            "Alt+F2",
            "Ctrl+Alt+KeyN",
        ] {
            assert!(
                accelerator.parse::<Shortcut>().is_ok(),
                "{accelerator} should parse"
            );
        }
        assert!("Ctrl+Shift+".parse::<Shortcut>().is_err());
    }
}
