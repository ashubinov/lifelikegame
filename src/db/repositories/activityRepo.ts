import { z } from 'zod';
import type { Clock, LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor } from '../client';

const activityRow = z.object({
  id: z.string(),
  type: z.string(),
  payload: z.string(),
  logical_date: z.string(),
  created_at: z.string(),
});

export interface ActivityEntry {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  logicalDate: LogicalDate;
  createdAt: string;
}

/** Append-only log of domain events; feeds Stats and the achievement engine (architecture §3). */
export function createActivityRepo(db: DbExecutor, clock: Clock) {
  return {
    async append(
      type: string,
      payload: Record<string, unknown>,
      logicalDate: LogicalDate,
    ): Promise<void> {
      await db.execute(
        'INSERT INTO activity_log (id, type, payload, logical_date, created_at) VALUES (?, ?, ?, ?, ?)',
        [newId(clock.now()), type, JSON.stringify(payload), logicalDate, clock.now().toISOString()],
      );
    },

    /** Entries of the given types whose logical date is in `[from, to]`, oldest first. */
    async listBetween(
      types: readonly string[],
      from: LogicalDate,
      to: LogicalDate,
    ): Promise<ActivityEntry[]> {
      if (types.length === 0) return [];
      const rows = await db.select(
        `SELECT * FROM activity_log
          WHERE type IN (${types.map(() => '?').join(', ')}) AND logical_date BETWEEN ? AND ?
          ORDER BY created_at, id`,
        [...types, from, to],
        activityRow,
      );
      return rows.map((row) => ({
        id: row.id,
        type: row.type,
        payload: JSON.parse(row.payload) as Record<string, unknown>,
        logicalDate: row.logical_date,
        createdAt: row.created_at,
      }));
    },

    async list(options: { type?: string; limit?: number } = {}): Promise<ActivityEntry[]> {
      const rows = await db.select(
        options.type
          ? 'SELECT * FROM activity_log WHERE type = ? ORDER BY created_at DESC, id DESC LIMIT ?'
          : 'SELECT * FROM activity_log ORDER BY created_at DESC, id DESC LIMIT ?',
        options.type ? [options.type, options.limit ?? 100] : [options.limit ?? 100],
        activityRow,
      );
      return rows.map((row) => ({
        id: row.id,
        type: row.type,
        payload: JSON.parse(row.payload) as Record<string, unknown>,
        logicalDate: row.logical_date,
        createdAt: row.created_at,
      }));
    },
  };
}

export type ActivityRepo = ReturnType<typeof createActivityRepo>;
