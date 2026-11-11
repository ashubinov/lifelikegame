import { invoke } from '@tauri-apps/api/core';
import Database from '@tauri-apps/plugin-sql';
import { clearOrphanedTransactions, type ExecuteResult, type SqlDriver } from './client';

/**
 * Opens the app database.
 *
 * `tauri-plugin-sql` is used for one thing only: its first `load` applies the pending embedded
 * migrations. Its connection pool is then closed, and every query of the app runs through the
 * `db_*` commands on ONE connection that Rust keeps open (`src-tauri/src/db.rs`): WAL, foreign
 * keys on, a 5 s busy timeout. With a single connection `BEGIN … COMMIT` sent as separate calls
 * is a real transaction; with the pool a statement could land on another connection, or the
 * connection could be retired in the middle of one (docs/decisions.md).
 */
export async function openTauriDriver(url?: string): Promise<SqlDriver> {
  // Rust decides which file this run uses: the real database, or `LLG_DB` (demo data).
  const migrations = await Database.load(url ?? (await invoke<string>('db_url')));
  await migrations.close();
  await invoke('db_open');

  const driver: SqlDriver = {
    select: (sql, params) => invoke<unknown[]>('db_select', { sql, params: [...params] }),
    execute: async (sql, params) => {
      const result = await invoke<ExecuteResult>('db_execute', { sql, params: [...params] });
      return { rowsAffected: result.rowsAffected, lastInsertId: result.lastInsertId };
    },
    close: () => invoke('db_close'),
  };
  // A reloaded page (hot reload, F5) may have left a transaction open on the connection, which
  // outlives the page: start clean.
  await clearOrphanedTransactions(driver, 1);
  return driver;
}
