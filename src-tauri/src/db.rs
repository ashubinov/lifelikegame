//! The app database connection (docs/01-architecture.md §4).
//!
//! Every query of the frontend runs on ONE SQLite connection that is opened once and kept for the
//! life of the process. That is what makes `BEGIN … COMMIT` sent as separate calls a real
//! transaction: there is no other connection a statement could land on.
//!
//! `tauri-plugin-sql` (still used to apply the embedded migrations) talks to a connection *pool*.
//! A pool gives no such guarantee — it may hand consecutive statements to different connections,
//! and it retires a connection once it reaches its maximum lifetime (30 minutes by default), even
//! in the middle of a transaction: the transaction is then rolled back silently and the remaining
//! statements are committed one by one. So the pool is only used for migrations and closed again.
//!
//! Values cross the boundary exactly as they did with the plugin (numbers are bound as REAL,
//! columns decode by their runtime storage class), so nothing above this module had to change.

use std::path::Path;
use std::str::FromStr;
use std::time::Duration;

use serde::Serialize;
use serde_json::{Map, Value as JsonValue};
use sqlx::sqlite::{
    SqliteArguments, SqliteConnectOptions, SqliteJournalMode, SqliteRow, SqliteSynchronous,
};
use sqlx::{Column, ConnectOptions, Connection, Row, SqliteConnection, TypeInfo, ValueRef};
use tauri::async_runtime::Mutex;

/// How long a statement waits for a lock held by another process (a backup snapshot) before it
/// fails with `database is locked`.
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

/// Managed state: the connection, or `None` before `db_open` / after `db_close`.
#[derive(Default)]
pub struct DbState {
    conn: Mutex<Option<SqliteConnection>>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteResult {
    pub rows_affected: u64,
    pub last_insert_id: i64,
}

pub type JsonRow = Map<String, JsonValue>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Opens the database file: WAL, foreign keys on, a busy timeout. The file must exist (the
/// migrations created it).
pub async fn connect(path: &Path) -> Result<SqliteConnection, String> {
    SqliteConnectOptions::from_str("sqlite:")
        .map_err(err)?
        .filename(path)
        .create_if_missing(false)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(BUSY_TIMEOUT)
        .disable_statement_logging()
        .connect()
        .await
        .map_err(|e| format!("open database: {e}"))
}

/// Binds JSON parameters the way `tauri-plugin-sql` does: null, text, numbers as REAL (SQLite's
/// column affinity turns `5.0` back into the integer 5), anything else as its JSON text.
fn bind<'q>(
    mut query: sqlx::query::Query<'q, sqlx::Sqlite, SqliteArguments<'q>>,
    params: Vec<JsonValue>,
) -> sqlx::query::Query<'q, sqlx::Sqlite, SqliteArguments<'q>> {
    for value in params {
        query = match value {
            JsonValue::Null => query.bind(None::<String>),
            JsonValue::String(text) => query.bind(text),
            JsonValue::Number(number) => query.bind(number.as_f64().unwrap_or_default()),
            JsonValue::Bool(flag) => query.bind(flag),
            other => query.bind(other.to_string()),
        };
    }
    query
}

/// One result row as a JSON object, each value decoded by its runtime storage class.
fn row_to_json(row: &SqliteRow) -> Result<JsonRow, String> {
    let mut out = Map::with_capacity(row.columns().len());
    for (index, column) in row.columns().iter().enumerate() {
        let raw = row.try_get_raw(index).map_err(err)?;
        let value = if raw.is_null() {
            JsonValue::Null
        } else {
            match raw.type_info().name() {
                "TEXT" | "DATE" | "TIME" | "DATETIME" => row
                    .try_get_unchecked::<String, _>(index)
                    .map_or(JsonValue::Null, JsonValue::String),
                "REAL" => row
                    .try_get_unchecked::<f64, _>(index)
                    .map_or(JsonValue::Null, JsonValue::from),
                "INTEGER" | "NUMERIC" => row
                    .try_get_unchecked::<i64, _>(index)
                    .map_or(JsonValue::Null, JsonValue::from),
                "BOOLEAN" => row
                    .try_get_unchecked::<bool, _>(index)
                    .map_or(JsonValue::Null, JsonValue::Bool),
                "BLOB" => row
                    .try_get_unchecked::<Vec<u8>, _>(index)
                    .map_or(JsonValue::Null, |bytes| {
                        JsonValue::Array(bytes.into_iter().map(JsonValue::from).collect())
                    }),
                "NULL" => JsonValue::Null,
                other => return Err(format!("unsupported datatype: {other}")),
            }
        };
        out.insert(column.name().to_string(), value);
    }
    Ok(out)
}

pub async fn select(
    conn: &mut SqliteConnection,
    sql: &str,
    params: Vec<JsonValue>,
) -> Result<Vec<JsonRow>, String> {
    let rows = bind(sqlx::query(sql), params)
        .fetch_all(&mut *conn)
        .await
        .map_err(err)?;
    rows.iter().map(row_to_json).collect()
}

pub async fn execute(
    conn: &mut SqliteConnection,
    sql: &str,
    params: Vec<JsonValue>,
) -> Result<ExecuteResult, String> {
    let done = bind(sqlx::query(sql), params)
        .execute(&mut *conn)
        .await
        .map_err(err)?;
    Ok(ExecuteResult {
        rows_affected: done.rows_affected(),
        last_insert_id: done.last_insert_rowid(),
    })
}

impl DbState {
    /// Opens the connection unless it is open already.
    pub async fn open(&self, path: &Path) -> Result<(), String> {
        let mut guard = self.conn.lock().await;
        if guard.is_none() {
            *guard = Some(connect(path).await?);
        }
        Ok(())
    }

    pub async fn select(&self, sql: &str, params: Vec<JsonValue>) -> Result<Vec<JsonRow>, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("the database is not open")?;
        select(conn, sql, params).await
    }

    pub async fn execute(
        &self,
        sql: &str,
        params: Vec<JsonValue>,
    ) -> Result<ExecuteResult, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("the database is not open")?;
        execute(conn, sql, params).await
    }

    /// Closes the connection (an open transaction is rolled back by SQLite).
    pub async fn close(&self) -> Result<(), String> {
        let taken = self.conn.lock().await.take();
        match taken {
            Some(conn) => conn.close().await.map_err(err),
            None => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    /// A fresh database file with one table.
    async fn fresh(dir: &Path) -> SqliteConnection {
        let path = dir.join("test.db");
        // `connect` refuses to create a file: make it the way the migrations would.
        let mut seed = SqliteConnectOptions::from_str("sqlite:")
            .unwrap()
            .filename(&path)
            .create_if_missing(true)
            .connect()
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE items (id TEXT PRIMARY KEY, n INTEGER, r REAL, t TEXT, b BLOB, flag INTEGER)",
        )
        .execute(&mut seed)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE kids (id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items (id))",
        )
        .execute(&mut seed)
        .await
        .unwrap();
        seed.close().await.unwrap();
        connect(&path).await.unwrap()
    }

    fn block<F: std::future::Future>(future: F) -> F::Output {
        tauri::async_runtime::block_on(future)
    }

    #[test]
    fn refuses_a_missing_file() {
        let dir = tempdir().unwrap();
        assert!(block(connect(&dir.path().join("nope.db"))).is_err());
    }

    #[test]
    fn values_round_trip_like_the_plugin() {
        let dir = tempdir().unwrap();
        block(async {
            let mut conn = fresh(dir.path()).await;
            let done = execute(
                &mut conn,
                "INSERT INTO items (id, n, r, t, flag) VALUES (?, ?, ?, ?, ?)",
                vec![
                    json!("a"),
                    json!(5),
                    json!(1.5),
                    json!("текст"),
                    json!(true),
                ],
            )
            .await
            .unwrap();
            assert_eq!(done.rows_affected, 1);

            execute(
                &mut conn,
                "INSERT INTO items (id, n, t) VALUES (?, ?, ?)",
                vec![json!("b"), JsonValue::Null, json!({"k": [1, 2]})],
            )
            .await
            .unwrap();

            let rows = select(
                &mut conn,
                "SELECT id, n, r, t, b, flag, COUNT(*) OVER () AS total FROM items ORDER BY id",
                vec![],
            )
            .await
            .unwrap();
            assert_eq!(rows.len(), 2);
            // An integer bound as REAL comes back as an integer thanks to the column affinity.
            assert_eq!(rows[0]["n"], json!(5));
            assert!(rows[0]["n"].is_i64());
            assert_eq!(rows[0]["r"], json!(1.5));
            assert_eq!(rows[0]["t"], json!("текст"));
            assert_eq!(rows[0]["b"], JsonValue::Null);
            assert_eq!(rows[0]["flag"], json!(1));
            assert_eq!(rows[0]["total"], json!(2));
            assert_eq!(rows[1]["n"], JsonValue::Null);
            assert_eq!(rows[1]["t"], json!(r#"{"k":[1,2]}"#));

            // Numbers also work where SQLite wants an integer.
            let limited = select(
                &mut conn,
                "SELECT id FROM items ORDER BY id LIMIT ? OFFSET ?",
                vec![json!(1), json!(1)],
            )
            .await
            .unwrap();
            assert_eq!(limited.len(), 1);
            assert_eq!(limited[0]["id"], json!("b"));
        });
    }

    #[test]
    fn separate_calls_form_one_transaction() {
        let dir = tempdir().unwrap();
        block(async {
            let mut conn = fresh(dir.path()).await;
            let count = |rows: Vec<JsonRow>| rows[0]["n"].as_i64().unwrap();

            // Rolled back: nothing stays.
            execute(&mut conn, "BEGIN IMMEDIATE", vec![]).await.unwrap();
            execute(
                &mut conn,
                "INSERT INTO items (id) VALUES (?)",
                vec![json!("x")],
            )
            .await
            .unwrap();
            execute(
                &mut conn,
                "INSERT INTO items (id) VALUES (?)",
                vec![json!("y")],
            )
            .await
            .unwrap();
            execute(&mut conn, "ROLLBACK", vec![]).await.unwrap();
            let rows = select(&mut conn, "SELECT COUNT(*) AS n FROM items", vec![])
                .await
                .unwrap();
            assert_eq!(count(rows), 0);

            // Committed: everything stays; a TEMP table lives across the calls, which is only
            // true on one and the same connection.
            execute(&mut conn, "BEGIN IMMEDIATE", vec![]).await.unwrap();
            execute(&mut conn, "CREATE TEMP TABLE scratch (x INTEGER)", vec![])
                .await
                .unwrap();
            execute(
                &mut conn,
                "INSERT INTO scratch (x) VALUES (?)",
                vec![json!(1)],
            )
            .await
            .unwrap();
            execute(
                &mut conn,
                "INSERT INTO items (id) VALUES (?)",
                vec![json!("z")],
            )
            .await
            .unwrap();
            execute(&mut conn, "COMMIT", vec![]).await.unwrap();
            let rows = select(&mut conn, "SELECT COUNT(*) AS n FROM scratch", vec![])
                .await
                .unwrap();
            assert_eq!(count(rows), 1);
            let rows = select(&mut conn, "SELECT COUNT(*) AS n FROM items", vec![])
                .await
                .unwrap();
            assert_eq!(count(rows), 1);

            // A second BEGIN reports the open transaction instead of silently nesting.
            execute(&mut conn, "BEGIN IMMEDIATE", vec![]).await.unwrap();
            let again = execute(&mut conn, "BEGIN IMMEDIATE", vec![]).await;
            assert!(again.unwrap_err().contains("within a transaction"));
            execute(&mut conn, "ROLLBACK", vec![]).await.unwrap();
        });
    }

    #[test]
    fn foreign_keys_are_enforced() {
        let dir = tempdir().unwrap();
        block(async {
            let mut conn = fresh(dir.path()).await;
            let orphan = execute(
                &mut conn,
                "INSERT INTO kids (id, item_id) VALUES (?, ?)",
                vec![json!("k"), json!("missing")],
            )
            .await;
            assert!(orphan.is_err());
        });
    }

    #[test]
    fn the_state_needs_an_open_connection_and_reopens_after_close() {
        let dir = tempdir().unwrap();
        block(async {
            fresh(dir.path()).await.close().await.unwrap();
            let path = dir.path().join("test.db");
            let state = DbState::default();
            assert!(state.select("SELECT 1 AS n", vec![]).await.is_err());

            state.open(&path).await.unwrap();
            state.open(&path).await.unwrap(); // idempotent
            let rows = state.select("SELECT 1 AS n", vec![]).await.unwrap();
            assert_eq!(rows[0]["n"], json!(1));

            // Closing drops a transaction that was left open.
            state.execute("BEGIN IMMEDIATE", vec![]).await.unwrap();
            state
                .execute("INSERT INTO items (id) VALUES (?)", vec![json!("lost")])
                .await
                .unwrap();
            state.close().await.unwrap();
            state.close().await.unwrap();
            assert!(state.execute("SELECT 1", vec![]).await.is_err());

            state.open(&path).await.unwrap();
            let rows = state
                .select("SELECT COUNT(*) AS n FROM items", vec![])
                .await
                .unwrap();
            assert_eq!(rows[0]["n"], json!(0));
        });
    }
}
