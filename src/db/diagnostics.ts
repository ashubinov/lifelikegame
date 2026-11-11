/**
 * Runtime self-check that a transaction stays on one connection (docs/decisions.md).
 *
 * The app's driver has a single connection, so this must always pass; the check stays as a guard
 * against a driver that pools. SQLite TEMP tables exist only on the connection that created them:
 * if two statements of one transaction reached different connections, the second one would fail
 * with "no such table". We exercise that pattern, with competing plain queries, many times.
 */
import { z } from 'zod';
import type { DbClient } from './client';

export interface AffinityReport {
  ok: boolean;
  iterations: number;
  /** First failure message, when `ok` is false. */
  error?: string;
}

const countRow = z.object({ n: z.number() });

export async function verifyConnectionAffinity(
  db: DbClient,
  iterations = 40,
): Promise<AffinityReport> {
  try {
    for (let i = 0; i < iterations; i += 1) {
      const table = `_affinity_${i}`;
      const noise = Array.from({ length: 3 }, () =>
        db.select('SELECT 1 AS n', [], countRow).then(() => undefined),
      );

      const inTransaction = db.transaction(async (tx) => {
        await tx.execute(`CREATE TEMP TABLE ${table} (x INTEGER)`);
        await tx.execute(`INSERT INTO ${table} (x) VALUES (?)`, [i]);
        await tx.execute(`INSERT INTO ${table} (x) VALUES (?)`, [i + 1]);
        const rows = await tx.select(`SELECT COUNT(*) AS n FROM ${table}`, [], countRow);
        if (rows[0]?.n !== 2)
          throw new Error(`transaction ${i}: expected 2 rows, got ${rows[0]?.n}`);
        await tx.execute(`DROP TABLE ${table}`);
      });

      await Promise.all([inTransaction, ...noise]);
    }
    return { ok: true, iterations };
  } catch (error) {
    return {
      ok: false,
      iterations,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
