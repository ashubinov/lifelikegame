//! Database commands for the frontend's `SqlDriver` (see `crate::db` for why the app does not use
//! the SQL plugin's pool for its queries). The frontend never names a file: the database is the
//! one this run uses (`migrations::db_file`).

use serde_json::Value as JsonValue;
use tauri::{AppHandle, Manager, State};

use crate::db::{DbState, ExecuteResult, JsonRow};
use crate::migrations;

/// Opens the app's single connection. Call after the migrations have run.
#[tauri::command]
pub async fn db_open(app: AppHandle, state: State<'_, DbState>) -> Result<(), String> {
    // `tauri-plugin-sql` keeps the database in the config dir (the data dir on Windows).
    let path = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(migrations::db_file());
    state.open(&path).await
}

#[tauri::command]
pub async fn db_select(
    state: State<'_, DbState>,
    sql: String,
    params: Vec<JsonValue>,
) -> Result<Vec<JsonRow>, String> {
    state.select(&sql, params).await
}

#[tauri::command]
pub async fn db_execute(
    state: State<'_, DbState>,
    sql: String,
    params: Vec<JsonValue>,
) -> Result<ExecuteResult, String> {
    state.execute(&sql, params).await
}

#[tauri::command]
pub async fn db_close(state: State<'_, DbState>) -> Result<(), String> {
    state.close().await
}
