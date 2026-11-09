import { invoke } from '@tauri-apps/api/core';
import Database from '@tauri-apps/plugin-sql';
import { clearOrphanedTransactions, type SqlDriver } from './client';

/**
 * Opens the app database through `tauri-plugin-sql`. The first load applies any pending
 * embedded migrations. SQLite runs with WAL, foreign keys and a 5 s busy timeout
 * (sqlx defaults), as required by docs/01-architecture.md §4.
 */
export async function openTauriDriver(url?: string): Promise<SqlDriver> {
  // Rust decides which file this run uses: the real database, or `LLG_DB` (demo data).
  const db = await Database.load(url ?? (await invoke<string>('db_url')));
  const driver: SqlDriver = {
    select: (sql, params) => db.select<unknown[]>(sql, [...params]),
    execute: async (sql, params) => {
      const result = await db.execute(sql, [...params]);
      return { rowsAffected: result.rowsAffected, lastInsertId: result.lastInsertId ?? null };
    },
    close: async () => {
      await db.close();
    },
  };
  // A reloaded page may have left a transaction open on a pooled connection; start clean.
  await clearOrphanedTransactions(driver);
  return driver;
}
