import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  clearOrphanedTransactions,
  createDbClient,
  DbRowError,
  isStuckTransactionError,
  normalizeParams,
  type ExecuteResult,
  type SqlDriver,
} from '@/db/client';
import { verifyConnectionAffinity } from '@/db/diagnostics';
import { applyMigrations, createSqliteDriver, createTestDb } from '@tests/utils/sqlite';

const idRow = z.object({ id: z.string(), n: z.number() });

function makeTable() {
  const t = createTestDb({ migrate: false });
  t.raw.exec('CREATE TABLE items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
  return t;
}

describe('normalizeParams', () => {
  it('maps undefined/null to NULL and booleans to 0/1', () => {
    expect(normalizeParams([undefined, null, true, false, 3, 'x'])).toEqual([
      null,
      null,
      1,
      0,
      3,
      'x',
    ]);
    expect(normalizeParams(undefined)).toEqual([]);
  });

  it('rejects objects, arrays, bigint and non-finite numbers', () => {
    expect(() => normalizeParams([{}])).toThrow(/JSON\.stringify/);
    expect(() => normalizeParams([[1]])).toThrow(TypeError);
    expect(() => normalizeParams([10n])).toThrow(TypeError);
    expect(() => normalizeParams([Number.NaN])).toThrow(/finite/);
    expect(() => normalizeParams([Number.POSITIVE_INFINITY])).toThrow(/finite/);
  });
});

describe('select / selectOne / execute', () => {
  it('parses rows with the given zod schema', async () => {
    const { db } = makeTable();
    await db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
    await db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['b', 2]);

    expect(await db.select('SELECT * FROM items ORDER BY n', [], idRow)).toEqual([
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ]);
    expect(await db.selectOne('SELECT * FROM items WHERE id = ?', ['b'], idRow)).toEqual({
      id: 'b',
      n: 2,
    });
    expect(await db.selectOne('SELECT * FROM items WHERE id = ?', ['zzz'], idRow)).toBeUndefined();
  });

  it('reports rows affected and the last insert id', async () => {
    const { db } = makeTable();
    const insert = await db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
    expect(insert.rowsAffected).toBe(1);
    const update = await db.execute('UPDATE items SET n = n + 1', []);
    expect(update.rowsAffected).toBe(1);
  });

  it('throws DbRowError when a row does not match the schema', async () => {
    const { db } = makeTable();
    await db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
    await expect(db.select('SELECT id FROM items', [], idRow)).rejects.toBeInstanceOf(DbRowError);
  });

  it('passes booleans and undefined through the normaliser', async () => {
    const { db } = makeTable();
    await db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', true]);
    const row = await db.selectOne('SELECT n FROM items', [], z.object({ n: z.number() }));
    expect(row?.n).toBe(1);
    await expect(
      db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['b', undefined]),
    ).rejects.toThrow(/NOT NULL/);
  });
});

describe('transaction', () => {
  it('commits everything when the callback succeeds', async () => {
    const { db } = makeTable();
    const result = await db.transaction(async (tx) => {
      await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
      await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['b', 2]);
      return 'done';
    });
    expect(result).toBe('done');
    expect(await db.select('SELECT * FROM items', [], idRow)).toHaveLength(2);
  });

  it('rolls everything back and rethrows when the callback throws', async () => {
    const { db } = makeTable();
    await expect(
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.select('SELECT * FROM items', [], idRow)).toEqual([]);
  });

  it('rolls back when a statement fails mid-way (constraint violation)', async () => {
    const { db } = makeTable();
    await expect(
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
        await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 2]); // duplicate PK
      }),
    ).rejects.toThrow(/UNIQUE/);
    expect(await db.select('SELECT * FROM items', [], idRow)).toEqual([]);
  });

  it('is usable again after a failed transaction', async () => {
    const { db } = makeTable();
    await expect(db.transaction(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await db.transaction((tx) => tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]));
    expect(await db.select('SELECT * FROM items', [], idRow)).toHaveLength(1);
  });

  it('serialises concurrent transactions and plain queries (never interleaves them)', async () => {
    const raw = new Database(':memory:');
    raw.exec('CREATE TABLE items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    const inner = createSqliteDriver(raw);
    const log: string[] = [];
    const spy: SqlDriver = {
      select: async (sql, params) => {
        log.push(`select ${sql.slice(0, 20)}`);
        await new Promise((r) => setTimeout(r, 2)); // yield so overlaps would show up
        return inner.select(sql, params);
      },
      execute: async (sql, params): Promise<ExecuteResult> => {
        log.push(sql.split(' ').slice(0, 2).join(' '));
        await new Promise((r) => setTimeout(r, 2));
        return inner.execute(sql, params);
      },
    };
    const db = createDbClient(spy);

    await Promise.all([
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
        await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['b', 2]);
      }),
      db.select('SELECT * FROM items', [], idRow),
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['c', 3]);
      }),
    ]);

    expect(log).toEqual([
      'BEGIN IMMEDIATE',
      'INSERT INTO',
      'INSERT INTO',
      'COMMIT',
      'select SELECT * FROM items',
      'BEGIN IMMEDIATE',
      'INSERT INTO',
      'COMMIT',
    ]);
  });

  it('keeps the chain alive after a failure so later calls still run', async () => {
    const { db } = makeTable();
    const failing = db.execute('INSERT INTO nope VALUES (1)');
    const next = db.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]);
    await expect(failing).rejects.toThrow();
    await expect(next).resolves.toMatchObject({ rowsAffected: 1 });
  });
});

describe('verifyConnectionAffinity', () => {
  it('passes on a single-connection driver', async () => {
    const { db } = createTestDb();
    const report = await verifyConnectionAffinity(db, 10);
    expect(report).toEqual({ ok: true, iterations: 10 });
  });

  it('detects a pool that hands consecutive statements to different connections', async () => {
    const connections = [new Database(':memory:'), new Database(':memory:')];
    for (const c of connections) applyMigrations(c);
    const drivers = connections.map((c) => createSqliteDriver(c));
    let turn = 0;
    const pooled: SqlDriver = {
      select: (sql, params) => drivers[turn++ % drivers.length]!.select(sql, params),
      execute: (sql, params) => drivers[turn++ % drivers.length]!.execute(sql, params),
    };

    const report = await verifyConnectionAffinity(createDbClient(pooled), 5);

    expect(report.ok).toBe(false);
    expect(report.error).toBeTruthy();
  });
});

describe('recovering from a transaction a reloaded page left open', () => {
  /** A driver whose connection already has a transaction open, as after a page reload. */
  function orphaned(failure: string) {
    const raw = new Database(':memory:');
    raw.exec('CREATE TABLE items (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    const inner = createSqliteDriver(raw);
    const calls: string[] = [];
    let open = true;
    const driver: SqlDriver = {
      select: (sql, params) => inner.select(sql, params),
      execute: (sql, params): Promise<ExecuteResult> => {
        calls.push(sql);
        if (sql === 'BEGIN IMMEDIATE' && open) return Promise.reject(new Error(failure));
        if (sql === 'ROLLBACK') {
          if (!open) return Promise.reject(new Error('cannot rollback - no transaction is active'));
          open = false;
          return Promise.resolve({ rowsAffected: 0, lastInsertId: null });
        }
        return inner.execute(sql, params);
      },
    };
    return { driver, calls, raw };
  }

  it('rolls the orphan back and retries the BEGIN once', async () => {
    const { driver, calls, raw } = orphaned('cannot start a transaction within a transaction');
    const db = createDbClient(driver);
    await db.transaction((tx) => tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1]));
    expect(raw.prepare('SELECT COUNT(*) AS n FROM items').get()).toEqual({ n: 1 });
    expect(calls.filter((sql) => sql === 'BEGIN IMMEDIATE')).toHaveLength(2);
    expect(calls).toContain('ROLLBACK');
  });

  it('also recovers from "database is locked" caused by an orphan on another connection', async () => {
    const { driver } = orphaned('error returned from database: (code: 5) database is locked');
    const db = createDbClient(driver);
    await expect(
      db.transaction((tx) => tx.execute('INSERT INTO items (id, n) VALUES (?, ?)', ['a', 1])),
    ).resolves.toMatchObject({ rowsAffected: 1 });
  });

  it('does not hide other failures of BEGIN', async () => {
    const driver: SqlDriver = {
      select: () => Promise.resolve([]),
      execute: () => Promise.reject(new Error('disk I/O error')),
    };
    await expect(createDbClient(driver).transaction(() => Promise.resolve(1))).rejects.toThrow(
      'disk I/O error',
    );
  });

  it('sweeps every connection for a leftover write lock after a lock error inside a transaction', async () => {
    const calls: string[] = [];
    const driver: SqlDriver = {
      select: () => Promise.resolve([]),
      execute: (sql): Promise<ExecuteResult> => {
        calls.push(sql);
        return Promise.resolve({ rowsAffected: 0, lastInsertId: null });
      },
    };
    const db = createDbClient(driver);
    await expect(
      db.transaction(() => Promise.reject(new Error('(code: 5) database is locked'))),
    ).rejects.toThrow('database is locked');
    // The ROLLBACK of the transaction, then one per pooled connection that might hold the lock.
    expect(calls.filter((sql) => sql === 'ROLLBACK').length).toBeGreaterThan(1);

    calls.length = 0;
    await expect(
      db.transaction(() => Promise.reject(new Error('constraint failed'))),
    ).rejects.toThrow('constraint failed');
    expect(calls.filter((sql) => sql === 'ROLLBACK')).toHaveLength(1);
  });

  it('knows which errors mean "stuck" and can sweep a clean connection without noise', async () => {
    expect(
      isStuckTransactionError(new Error('cannot start a transaction within a transaction')),
    ).toBe(true);
    expect(
      isStuckTransactionError('error returned from database: (code: 5) database is locked'),
    ).toBe(true);
    expect(isStuckTransactionError(new Error('no such table: x'))).toBe(false);
    const { driver } = orphaned('x');
    await clearOrphanedTransactions(driver);
    await expect(clearOrphanedTransactions(driver)).resolves.toBeUndefined();
  });
});
