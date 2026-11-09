/**
 * Node-only SQLite test harness (docs/testing.md layer 2).
 *
 * Runs the *real* migration files from src-tauri/migrations on `better-sqlite3`, behind
 * the same `SqlDriver` contract the Tauri plugin implements, so repositories are tested
 * against production SQL without any Tauri runtime.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import {
  createDbClient,
  type DbClient,
  type ExecuteResult,
  type SqlDriver,
  type SqlParam,
} from '@/db/client';

// Resolved from the working directory (vitest runs from the repo root) rather than from
// `import.meta.url`, which is not a file URL inside the jsdom environment.
export const MIGRATIONS_DIR = resolve(process.cwd(), 'src-tauri', 'migrations');

export interface MigrationFile {
  version: number;
  name: string;
  sql: string;
}

export function loadMigrationFiles(): MigrationFile[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort()
    .map((file) => ({
      version: Number(file.slice(0, 4)),
      name: file.slice(5, -4),
      sql: readFileSync(join(MIGRATIONS_DIR, file), 'utf8'),
    }));
}

/** Applies migrations the way the Rust runner does: each one inside its own transaction. */
export function applyMigrations(raw: Database.Database, upTo = Number.POSITIVE_INFINITY): void {
  for (const migration of loadMigrationFiles()) {
    if (migration.version > upTo) break;
    raw.exec('BEGIN');
    try {
      raw.exec(migration.sql);
      raw.exec('COMMIT');
    } catch (error) {
      raw.exec('ROLLBACK');
      throw new Error(`Migration ${migration.version} (${migration.name}) failed`, {
        cause: error,
      });
    }
  }
}

export function createSqliteDriver(raw: Database.Database): SqlDriver {
  return {
    select: (sql, params) => Promise.resolve(raw.prepare(sql).all(...params)),
    execute: (sql, params) => {
      const statement = raw.prepare(sql);
      if (statement.reader) {
        statement.all(...params);
        return Promise.resolve<ExecuteResult>({ rowsAffected: 0, lastInsertId: null });
      }
      const info = statement.run(...params);
      return Promise.resolve<ExecuteResult>({
        rowsAffected: info.changes,
        lastInsertId: Number(info.lastInsertRowid),
      });
    },
    close: () => {
      raw.close();
      return Promise.resolve();
    },
  };
}

export interface TestDb {
  db: DbClient;
  raw: Database.Database;
  driver: SqlDriver;
}

/** A fresh in-memory database with every migration applied (unless `migrate: false`). */
export function createTestDb(
  options: { migrate?: boolean; wrapDriver?: (driver: SqlDriver) => SqlDriver } = {},
): TestDb {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  if (options.migrate !== false) applyMigrations(raw);
  const driver = options.wrapDriver?.(createSqliteDriver(raw)) ?? createSqliteDriver(raw);
  return { db: createDbClient(driver), raw, driver };
}

export type { SqlParam };
