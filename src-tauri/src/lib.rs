//! LifeLikeGame native host. Intentionally thin: windowing, tray, logging, the SQL
//! plugin with embedded migrations, the vault (file access + watcher) and, in later
//! milestones, secrets and backups. Business logic lives in TypeScript.

mod backup;
mod commands;
mod data;
mod db;
mod migrations;
mod notify;
mod quick_add;
mod shortcuts;
mod state;
mod tray;
mod vault;
mod vault_watch;
mod window;

use std::time::Duration;

use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};
use tauri_plugin_window_state::StateFlags;

use crate::state::AppState;
use crate::window::MAIN_WINDOW;

/// How long we wait for the frontend's `app_ready` before showing the window anyway,
/// so a broken frontend can never leave the user with an invisible app.
const SHOW_WINDOW_FALLBACK: Duration = Duration::from_secs(8);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let started_minimized = std::env::args().any(|arg| arg == "--minimized");

    tauri::Builder::default()
        // Must be the first plugin: a second launch just focuses the running window.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            window::show_main_window(app);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Visibility is controlled by `app_ready` / the tray, not restored.
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(&migrations::db_url(), migrations::all())
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Autostart launches the app with `--minimized`: it waits in the tray (unless
        // `general.start_minimized` is off, see `app_ready`).
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .manage(AppState::new(started_minimized))
        .manage(commands::vault::VaultState::default())
        .manage(commands::secrets::SecretsState::native())
        .manage(commands::data::DataState::default())
        .manage(db::DbState::default())
        .invoke_handler(tauri::generate_handler![
            commands::system::set_minimize_to_tray,
            commands::db::db_open,
            commands::db::db_select,
            commands::db::db_execute,
            commands::db::db_close,
            commands::system::app_ready,
            commands::system::set_tray_labels,
            commands::system::set_tray_tooltip,
            commands::system::notify_show,
            commands::system::global_shortcuts_set,
            commands::system::autostart_set,
            commands::system::autostart_get,
            commands::system::quick_add_show,
            commands::system::quick_add_hide,
            commands::system::main_window_show,
            commands::system::db_url,
            commands::avatar::avatar_save,
            commands::avatar::avatar_read,
            commands::avatar::avatar_delete,
            commands::sounds::sound_save,
            commands::sounds::sound_read,
            commands::sounds::sound_delete,
            commands::export::export_text_file,
            commands::export::export_json_file,
            commands::backgrounds::background_save,
            commands::backgrounds::background_read,
            commands::backgrounds::background_delete,
            commands::data::data_paths,
            commands::data::backup_create,
            commands::data::backup_list,
            commands::data::backup_prune,
            commands::data::backup_export,
            commands::data::backup_pick_folder,
            commands::data::backup_inspect,
            commands::data::backup_restore,
            commands::data::restore_report_take,
            commands::data::import_json_pick,
            commands::data::data_folder_open,
            commands::data::backup_folder_open,
            commands::data::logs_folder_open,
            commands::data::logs_clear,
            commands::secrets::secrets_set,
            commands::secrets::secrets_get,
            commands::secrets::secrets_has,
            commands::secrets::secrets_delete,
            commands::vault::vault_configure,
            commands::vault::vault_probe,
            commands::vault::vault_info,
            commands::vault::vault_scan,
            commands::vault::vault_stat,
            commands::vault::vault_read,
            commands::vault::vault_read_many,
            commands::vault::vault_read_bytes,
            commands::vault::vault_write,
            commands::vault::vault_rewrite_external,
            commands::vault::vault_write_bytes,
            commands::vault::vault_mkdir,
            commands::vault::vault_rename,
            commands::vault::vault_trash,
            commands::vault::vault_list_trash,
            commands::vault::vault_reveal,
            commands::vault::vault_open_external,
            commands::vault::vault_watch_start,
            commands::vault::vault_watch_stop,
        ])
        .setup(|app| {
            let handle = app.handle();

            // `tauri-plugin-sql` resolves the database inside the app *config* dir and
            // everything else uses the *data* dir. On Windows both are the same
            // (%APPDATA%\com.lifelikegame.app); warn loudly if that ever stops being true.
            let data_dir = handle.path().app_data_dir()?;
            let config_dir = handle.path().app_config_dir()?;

            handle.plugin(
                tauri_plugin_log::Builder::new()
                    .level(log::LevelFilter::Info)
                    .max_file_size(1_000_000)
                    .rotation_strategy(RotationStrategy::KeepSome(5))
                    .targets([
                        Target::new(TargetKind::Stdout),
                        Target::new(TargetKind::Folder {
                            path: data_dir.join("logs"),
                            file_name: Some("lifelikegame".into()),
                        }),
                    ])
                    .build(),
            )?;

            if data_dir != config_dir {
                log::warn!(
                    "app data dir ({}) differs from app config dir ({}); the database lives in the latter",
                    data_dir.display(),
                    config_dir.display()
                );
            }

            // A restore staged before the restart replaces the files now, before the
            // frontend opens the database (docs/build-release.md "Backup & restore").
            let (stamp, _) = commands::data::utc_stamp();
            match data::apply_pending_restore(&data_dir, &migrations::db_file(), &stamp) {
                Ok(Some(report)) => log::info!(
                    "restored a backup from {} (schema {})",
                    report.manifest.created_at,
                    report.manifest.schema_version
                ),
                Ok(None) => {}
                Err(error) => log::error!("applying the staged restore failed: {error}"),
            }

            match backup::backup_before_migration(
                &config_dir,
                &migrations::db_file(),
                migrations::latest_version(),
            ) {
                Ok(Some(path)) => log::info!("pre-migration backup written to {}", path.display()),
                Ok(None) => {}
                Err(error) => log::error!("pre-migration backup failed: {error}"),
            }

            tray::setup(handle)?;

            if !handle.state::<AppState>().started_minimized() {
                let handle = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(SHOW_WINDOW_FALLBACK);
                    if !handle.state::<AppState>().window_was_shown() {
                        log::warn!("frontend did not signal readiness; showing the window anyway");
                        window::show_main_window(&handle);
                    }
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN_WINDOW && window.state::<AppState>().minimize_to_tray() {
                    api.prevent_close();
                    let _ = window.hide();
                    // The frontend shows a one-time hint that the app keeps running in the tray.
                    let _ = window.emit("window-hidden-to-tray", ());
                } else if window.label() == quick_add::QUICK_ADD_WINDOW {
                    // The quick-add window is reused: hide it instead of destroying it.
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running the LifeLikeGame application");
}
