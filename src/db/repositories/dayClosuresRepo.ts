import { z } from 'zod';
import { daySummarySchema, type DaySummary } from '@/domain/gamification/events';
import type { Clock, LogicalDate } from '@/domain/time';
import type { DbExecutor } from '../client';
import { jsonColumn, toJsonColumn } from '../schemas/common';

const closureRow = z.object({
  date: z.string(),
  closed_at: z.string(),
  summary: jsonColumn(daySummarySchema),
});
const dateRow = z.object({ date: z.string().nullable() });

export interface DayClosure {
  date: LogicalDate;
  closedAt: string;
  summary: DaySummary;
}

/** Which logical days have been closed (docs/01-architecture.md §6). One row per day, ever. */
export function createDayClosuresRepo(db: DbExecutor, clock: Clock) {
  return {
    async lastClosedDate(): Promise<LogicalDate | null> {
      const row = await db.selectOne('SELECT MAX(date) AS date FROM day_closures', [], dateRow);
      return row?.date ?? null;
    },

    async isClosed(date: LogicalDate): Promise<boolean> {
      const row = await db.selectOne(
        'SELECT date FROM day_closures WHERE date = ?',
        [date],
        z.object({ date: z.string() }),
      );
      return row !== undefined;
    },

    /** Records a closure. Returns `false` (and writes nothing) if the day was already closed. */
    async insert(date: LogicalDate, summary: DaySummary): Promise<boolean> {
      const result = await db.execute(
        'INSERT OR IGNORE INTO day_closures (date, closed_at, summary) VALUES (?, ?, ?)',
        [date, clock.now().toISOString(), toJsonColumn(daySummarySchema, summary)],
      );
      return result.rowsAffected > 0;
    },

    /** Days whose global streak was protected by a freeze token (they count as active). */
    async frozenDates(): Promise<LogicalDate[]> {
      const rows = await db.select(
        `SELECT date FROM day_closures WHERE json_extract(summary, '$.streakFrozen') = 1`,
        [],
        z.object({ date: z.string() }),
      );
      return rows.map((row) => row.date);
    },

    async list(limit = 100): Promise<DayClosure[]> {
      const rows = await db.select(
        'SELECT * FROM day_closures ORDER BY date DESC LIMIT ?',
        [limit],
        closureRow,
      );
      return rows.map((row) => ({ date: row.date, closedAt: row.closed_at, summary: row.summary }));
    },
  };
}

export type DayClosuresRepo = ReturnType<typeof createDayClosuresRepo>;
