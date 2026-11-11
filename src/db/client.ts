/**
 * Database access abstraction (docs/01-architecture.md §5).
 *
 * - `SqlDriver` is the minimal raw contract: the Tauri SQL plugin implements it in the
 *   app, `better-sqlite3` implements it in tests.
 * - `createDbClient` adds what the app needs on top: zod-validated rows, parameter
 *   normalisation, and transactions.
 *
 * Transactions: the app's driver runs every statement on ONE connection (see
 * `tauriDriver.ts` and `src-tauri/src/db.rs`), so `BEGIN … COMMIT` sent as separate calls is
 * a real transaction — as long as nothing else slips a statement in between. Every operation
 * therefore goes through one async mutex, and `transaction()` holds it for its whole
 * duration. Inside the callback you MUST use the `tx` executor you are given; calling the
 * outer client from within would wait for the mutex forever.
 */
import type { ZodType } from 'zod';
import { AsyncMutex } from '@/lib/mutex';

export interface ExecuteResult {
  rowsAffected: number;
  lastInsertId: number | null;
}

export type SqlParam = string | number | null;

/** Raw driver contract. Statements use `?` placeholders. */
export interface SqlDriver {
  select(sql: string, params: readonly SqlParam[]): Promise<unknown[]>;
  execute(sql: string, params: readonly SqlParam[]): Promise<ExecuteResult>;
  close?(): Promise<void>;
}

/** Anything repositories may run queries on: the client itself or a transaction. */
export interface DbExecutor {
  /** Runs a query and validates every row with `schema`. */
  select<T>(sql: string, params: readonly unknown[] | undefined, schema: ZodType<T>): Promise<T[]>;
  /** Like `select`, but returns the first row or `undefined`. */
  selectOne<T>(
    sql: string,
    params: readonly unknown[] | undefined,
    schema: ZodType<T>,
  ): Promise<T | undefined>;
  execute(sql: string, params?: readonly unknown[]): Promise<ExecuteResult>;
}

export interface DbClient extends DbExecutor {
  /**
   * Runs `fn` inside `BEGIN IMMEDIATE … COMMIT`. Rolls back (and rethrows) when `fn`
   * throws. Use only the `tx` argument inside `fn`.
   */
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export class DbRowError extends Error {
  constructor(
    message: string,
    readonly sql: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DbRowError';
  }
}

/**
 * A transaction left open by a page that was reloaded (a hot reload, F5, a crash) stays open on
 * the connection, which outlives the page: the next `BEGIN` then fails with "cannot start a
 * transaction within a transaction". "database is locked" means another process holds the file
 * (it was also what a stray pooled connection produced before the app had a single one).
 */
export function isStuckTransactionError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /within a transaction|database is locked|database table is locked|SQLITE_BUSY/i.test(text);
}

/**
 * Rolls back whatever transaction a previous page left open. `ROLLBACK` on a connection without a
 * transaction fails harmlessly. One attempt is enough for the app's single connection; the default
 * of a few is kept for drivers that pool.
 */
export async function clearOrphanedTransactions(driver: SqlDriver, attempts = 4): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    try {
      await driver.execute('ROLLBACK', []);
    } catch {
      // "cannot rollback - no transaction is active": nothing to clean on this connection.
    }
  }
}

/** `undefined` → NULL, booleans → 0/1. Anything non-primitive is a programming error. */
export function normalizeParams(params: readonly unknown[] | undefined): SqlParam[] {
  return (params ?? []).map((value, index) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError(`SQL parameter #${index + 1} is not finite`);
      return value;
    }
    if (typeof value === 'string') return value;
    throw new TypeError(
      `SQL parameter #${index + 1} must be a string, number, boolean or null (got ${typeof value}). ` +
        'Serialize JSON explicitly with JSON.stringify.',
    );
  });
}

function makeExecutor(driver: SqlDriver): DbExecutor {
  async function select<T>(
    sql: string,
    params: readonly unknown[] | undefined,
    schema: ZodType<T>,
  ): Promise<T[]> {
    const rows = await driver.select(sql, normalizeParams(params));
    return rows.map((row) => {
      const parsed = schema.safeParse(row);
      if (!parsed.success) {
        throw new DbRowError(`Row failed validation: ${parsed.error.message}`, sql, {
          cause: parsed.error,
        });
      }
      return parsed.data;
    });
  }

  return {
    select,
    async selectOne(sql, params, schema) {
      return (await select(sql, params, schema))[0];
    },
    execute: (sql, params) => driver.execute(sql, normalizeParams(params)),
  };
}

export function createDbClient(driver: SqlDriver): DbClient {
  const mutex = new AsyncMutex();
  const direct = makeExecutor(driver);

  return {
    select: (sql, params, schema) => mutex.run(() => direct.select(sql, params, schema)),
    selectOne: (sql, params, schema) => mutex.run(() => direct.selectOne(sql, params, schema)),
    execute: (sql, params) => mutex.run(() => direct.execute(sql, params)),

    transaction: <T>(fn: (tx: DbExecutor) => Promise<T>) =>
      mutex.run(async () => {
        try {
          await driver.execute('BEGIN IMMEDIATE', []);
        } catch (error) {
          if (!isStuckTransactionError(error)) throw error;
          // An orphaned transaction blocks us: clear it and try once more.
          await clearOrphanedTransactions(driver);
          await driver.execute('BEGIN IMMEDIATE', []);
        }
        try {
          const result = await fn(direct);
          await driver.execute('COMMIT', []);
          return result;
        } catch (error) {
          try {
            await driver.execute('ROLLBACK', []);
          } catch {
            // The original error is the interesting one; a failed rollback usually
            // means the transaction was already aborted by SQLite.
          }
          // Belt and braces for a driver that pools: there the ROLLBACK above may have hit another
          // connection than the one holding the write lock. On a single connection this is a no-op.
          if (isStuckTransactionError(error)) await clearOrphanedTransactions(driver);
          throw error;
        }
      }),

    close: () => mutex.run(async () => driver.close?.()),
  };
}
