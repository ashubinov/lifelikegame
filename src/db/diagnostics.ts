/**
 * Runtime self-check for the connection-affinity risk of `tauri-plugin-sql`
 * (docs/decisions.md, "DB transactions go through a single async mutex").
 *
 * SQLite TEMP tables exist only on the connection that created them. If the pool hands
 * two statements of one transaction to different connections, the second one fails with
 * "no such table". We exercise that pattern, with competing plain queries, many times.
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
