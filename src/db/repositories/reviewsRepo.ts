import { z } from 'zod';
import { REVIEW_TYPES, type ReviewType } from '@/domain/reviews/periods';
import type { Clock, LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor } from '../client';
import { jsonColumn } from '../schemas/common';

/** One "Top 3 for tomorrow" item: an existing task, or a title that became a new task. */
export const top3ItemSchema = z.object({
  taskId: z.string().nullable(),
  title: z.string(),
});
export type Top3Item = z.infer<typeof top3ItemSchema>;

const answersSchema = z.record(z.string(), z.string());

const reviewRow = z.object({
  id: z.string(),
  type: z.enum(REVIEW_TYPES),
  period_start: z.string(),
  period_end: z.string(),
  mood: z.number().int().nullable(),
  energy: z.number().int().nullable(),
  answers: jsonColumn(answersSchema).catch({}),
  top3_next: jsonColumn(z.array(top3ItemSchema)).catch([]),
  ai_summary: z.string().nullable(),
  note_path: z.string().nullable(),
  xp_event_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export interface Review {
  id: string;
  type: ReviewType;
  periodStart: LogicalDate;
  periodEnd: LogicalDate;
  mood: number | null;
  energy: number | null;
  answers: Record<string, string>;
  top3Next: Top3Item[];
  aiSummary: string | null;
  notePath: string | null;
  xpEventId: string | null;
  createdAt: string;
  updatedAt: string;
}

function map(row: z.infer<typeof reviewRow>): Review {
  return {
    id: row.id,
    type: row.type,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    mood: row.mood,
    energy: row.energy,
    answers: row.answers,
    top3Next: row.top3_next,
    aiSummary: row.ai_summary,
    notePath: row.note_path,
    xpEventId: row.xp_event_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ReviewInput {
  type: ReviewType;
  periodStart: LogicalDate;
  periodEnd: LogicalDate;
  mood: number | null;
  energy: number | null;
  answers: Record<string, string>;
  top3Next: Top3Item[];
}

export interface ReviewFilter {
  types?: readonly ReviewType[];
  from?: LogicalDate;
  to?: LogicalDate;
  moodMin?: number;
  moodMax?: number;
  limit?: number;
}

/** Daily / weekly / monthly reviews (docs/02-data-model.md "Reviews"): one per type and period. */
export function createReviewsRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();
  return {
    async get(id: string): Promise<Review | undefined> {
      const row = await db.selectOne('SELECT * FROM reviews WHERE id = ?', [id], reviewRow);
      return row ? map(row) : undefined;
    },

    async find(type: ReviewType, periodStart: LogicalDate): Promise<Review | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM reviews WHERE type = ? AND period_start = ?',
        [type, periodStart],
        reviewRow,
      );
      return row ? map(row) : undefined;
    },

    /** Inserts or updates the review of that period. Returns its id. */
    async upsert(input: ReviewInput): Promise<string> {
      const existing = await db.selectOne(
        'SELECT id FROM reviews WHERE type = ? AND period_start = ?',
        [input.type, input.periodStart],
        z.object({ id: z.string() }),
      );
      const answers = JSON.stringify(input.answers);
      const top3 = JSON.stringify(input.top3Next);
      if (existing) {
        await db.execute(
          `UPDATE reviews SET period_end = ?, mood = ?, energy = ?, answers = ?, top3_next = ?,
                  updated_at = ?
            WHERE id = ?`,
          [input.periodEnd, input.mood, input.energy, answers, top3, nowIso(), existing.id],
        );
        return existing.id;
      }
      const id = newId(clock.now());
      await db.execute(
        `INSERT INTO reviews (id, type, period_start, period_end, mood, energy, answers, top3_next,
                              created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.type,
          input.periodStart,
          input.periodEnd,
          input.mood,
          input.energy,
          answers,
          top3,
          nowIso(),
          nowIso(),
        ],
      );
      return id;
    },

    async setXpEvent(id: string, xpEventId: string | null): Promise<void> {
      await db.execute('UPDATE reviews SET xp_event_id = ? WHERE id = ?', [xpEventId, id]);
    },

    async setNotePath(id: string, notePath: string | null): Promise<void> {
      await db.execute('UPDATE reviews SET note_path = ? WHERE id = ?', [notePath, id]);
    },

    async setAiSummary(id: string, summary: string | null): Promise<void> {
      await db.execute('UPDATE reviews SET ai_summary = ?, updated_at = ? WHERE id = ?', [
        summary,
        nowIso(),
        id,
      ]);
    },

    /** Newest period first. */
    async list(filter: ReviewFilter = {}): Promise<Review[]> {
      const where: string[] = [];
      const params: unknown[] = [];
      if (filter.types && filter.types.length > 0) {
        where.push(`type IN (${filter.types.map(() => '?').join(', ')})`);
        params.push(...filter.types);
      }
      if (filter.from) {
        where.push('period_end >= ?');
        params.push(filter.from);
      }
      if (filter.to) {
        where.push('period_start <= ?');
        params.push(filter.to);
      }
      if (filter.moodMin !== undefined) {
        where.push('mood >= ?');
        params.push(filter.moodMin);
      }
      if (filter.moodMax !== undefined) {
        where.push('mood <= ?');
        params.push(filter.moodMax);
      }
      const rows = await db.select(
        `SELECT * FROM reviews ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY period_start DESC, type LIMIT ?`,
        [...params, filter.limit ?? 500],
        reviewRow,
      );
      return rows.map(map);
    },
  };
}

export type ReviewsRepo = ReturnType<typeof createReviewsRepo>;
