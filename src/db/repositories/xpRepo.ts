import { z } from 'zod';
import { XP_REASONS, type XpEvent, type XpReason } from '@/domain/gamification/events';
import type { Clock, LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor } from '../client';
import { bool01, isoTimestamp } from '../schemas/common';

const xpRowSchema = z.object({
  id: z.string(),
  amount: z.number().int(),
  reason: z.enum(XP_REASONS),
  source_type: z.string().nullable(),
  source_id: z.string().nullable(),
  skill_id: z.string().nullable(),
  counts_for_profile: bool01,
  logical_date: z.string(),
  meta: z.string().nullable(),
  created_at: isoTimestamp,
  reverted_at: z.string().nullable(),
});

const totalRow = z.object({ total: z.number().nullable() });
const sourceTotalRow = z.object({ source_id: z.string(), total: z.number() });
const levelRow = z.object({
  id: z.string(),
  level: z.number().int(),
  reached_at: z.string(),
  total_xp_at: z.number().int(),
});

export interface NewXpEvent {
  amount: number;
  reason: XpReason;
  sourceType?: string | null;
  sourceId?: string | null;
  skillId?: string | null;
  countsForProfile?: boolean;
  logicalDate: LogicalDate;
  meta?: Record<string, unknown> | null;
}

export interface LevelHistoryEntry {
  id: string;
  level: number;
  reachedAt: string;
  totalXpAt: number;
}

const CHUNK = 400;

function mapEvent(row: z.infer<typeof xpRowSchema>): XpEvent {
  let meta: Record<string, unknown> | null = null;
  if (row.meta !== null) {
    try {
      const parsed: unknown = JSON.parse(row.meta);
      if (typeof parsed === 'object' && parsed !== null) meta = parsed as Record<string, unknown>;
    } catch {
      meta = null;
    }
  }
  return {
    id: row.id,
    amount: row.amount,
    reason: row.reason,
    sourceType: row.source_type,
    sourceId: row.source_id,
    skillId: row.skill_id,
    countsForProfile: row.counts_for_profile,
    logicalDate: row.logical_date,
    meta,
    createdAt: row.created_at,
    revertedAt: row.reverted_at,
  };
}

/** The XP ledger (docs/02-data-model.md "XP ledger & levels"): append-only, reverted by timestamp. */
export function createXpRepo(db: DbExecutor, clock: Clock) {
  return {
    async insert(event: NewXpEvent): Promise<string> {
      const id = newId(clock.now());
      await db.execute(
        `INSERT INTO xp_events (
           id, amount, reason, source_type, source_id, skill_id, counts_for_profile,
           logical_date, meta, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          event.amount,
          event.reason,
          event.sourceType ?? null,
          event.sourceId ?? null,
          event.skillId ?? null,
          event.countsForProfile === false ? 0 : 1,
          event.logicalDate,
          event.meta ? JSON.stringify(event.meta) : null,
          clock.now().toISOString(),
        ],
      );
      return id;
    },

    /**
     * Marks every live event of a source as reverted. Returns the profile XP that was taken
     * back (the sum of `amount` over events that counted for the profile). With `reasons`, only
     * events of those reasons are touched (a habit log keeps its streak bonus when only its own
     * XP is recomputed).
     */
    async revertBySource(
      sourceType: string,
      sourceId: string,
      reasons?: readonly XpReason[],
    ): Promise<number> {
      const filter =
        reasons && reasons.length > 0
          ? ` AND reason IN (${reasons.map(() => '?').join(', ')})`
          : '';
      const params = [sourceType, sourceId, ...(reasons ?? [])];
      const live = await db.select(
        `SELECT * FROM xp_events
          WHERE source_type = ? AND source_id = ? AND reverted_at IS NULL${filter}`,
        params,
        xpRowSchema,
      );
      if (live.length === 0) return 0;
      await db.execute(
        `UPDATE xp_events SET reverted_at = ?
          WHERE source_type = ? AND source_id = ? AND reverted_at IS NULL${filter}`,
        [clock.now().toISOString(), ...params],
      );
      return live.filter((row) => row.counts_for_profile).reduce((sum, row) => sum + row.amount, 0);
    },

    /** Total profile XP: live events that count for the profile. */
    async totalProfileXp(): Promise<number> {
      const row = await db.selectOne(
        `SELECT SUM(amount) AS total FROM xp_events
          WHERE reverted_at IS NULL AND counts_for_profile = 1`,
        [],
        totalRow,
      );
      return row?.total ?? 0;
    },

    /** Profile XP earned on one logical date. */
    async profileXpOn(date: LogicalDate): Promise<number> {
      const row = await db.selectOne(
        `SELECT SUM(amount) AS total FROM xp_events
          WHERE reverted_at IS NULL AND counts_for_profile = 1 AND logical_date = ?`,
        [date],
        totalRow,
      );
      return row?.total ?? 0;
    },

    /** Live profile XP per source id (e.g. XP shown next to each finished task). */
    async profileXpBySource(
      sourceType: string,
      sourceIds: readonly string[],
    ): Promise<Map<string, number>> {
      const map = new Map<string, number>();
      for (let i = 0; i < sourceIds.length; i += CHUNK) {
        const ids = sourceIds.slice(i, i + CHUNK);
        const rows = await db.select(
          `SELECT source_id, SUM(amount) AS total FROM xp_events
            WHERE source_type = ? AND reverted_at IS NULL AND counts_for_profile = 1
              AND source_id IN (${ids.map(() => '?').join(', ')})
            GROUP BY source_id`,
          [sourceType, ...ids],
          sourceTotalRow,
        );
        for (const row of rows) map.set(row.source_id, row.total);
      }
      return map;
    },

    async listForSource(sourceType: string, sourceId: string): Promise<XpEvent[]> {
      const rows = await db.select(
        'SELECT * FROM xp_events WHERE source_type = ? AND source_id = ? ORDER BY created_at',
        [sourceType, sourceId],
        xpRowSchema,
      );
      return rows.map(mapEvent);
    },

    // ---- Level history ------------------------------------------------------------

    /** The highest level ever reached (1 when nothing was recorded). */
    async highestLevelReached(): Promise<number> {
      const row = await db.selectOne('SELECT MAX(level) AS total FROM level_history', [], totalRow);
      return Math.max(1, row?.total ?? 1);
    },

    async recordLevelUp(level: number, totalXpAt: number): Promise<void> {
      await db.execute(
        'INSERT INTO level_history (id, level, reached_at, total_xp_at) VALUES (?, ?, ?, ?)',
        [newId(clock.now()), level, clock.now().toISOString(), totalXpAt],
      );
    },

    async levelHistory(): Promise<LevelHistoryEntry[]> {
      const rows = await db.select(
        'SELECT * FROM level_history ORDER BY reached_at, level',
        [],
        levelRow,
      );
      return rows.map((row) => ({
        id: row.id,
        level: row.level,
        reachedAt: row.reached_at,
        totalXpAt: row.total_xp_at,
      }));
    },
  };
}

export type XpRepo = ReturnType<typeof createXpRepo>;
