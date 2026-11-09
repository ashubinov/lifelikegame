import { z } from 'zod';
import type { Habit, HabitLog, HabitLogStatus } from '@/domain/habits/types';
import type { Clock, LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor, SqlParam } from '../client';
import { habitLogRowSchema, habitRowSchema, mapHabitLogRow, mapHabitRow } from '../schemas/habit';

/** Columns `update()` may touch, by domain field name. */
const COLUMNS = {
  title: 'title',
  description: 'description',
  kind: 'kind',
  targetValue: 'target_value',
  schedule: 'schedule',
  difficulty: 'difficulty',
  goalId: 'goal_id',
  skillId: 'skill_id',
  reminderTime: 'reminder_time',
  color: 'color',
  icon: 'icon',
  freezeTokens: 'freeze_tokens',
  active: 'active',
  sortOrder: 'sort_order',
  startDate: 'start_date',
  archivedAt: 'archived_at',
} as const;

export type HabitColumnPatch = {
  [K in keyof typeof COLUMNS]?: K extends keyof Habit ? Habit[K] : never;
};

export interface InsertHabit {
  id?: string;
  title: string;
  description?: string | null;
  kind: Habit['kind'];
  targetValue: number;
  schedule: Habit['schedule'];
  difficulty: Habit['difficulty'];
  goalId?: string | null;
  skillId?: string | null;
  reminderTime?: string | null;
  color?: string | null;
  icon?: string | null;
  source?: Habit['source'];
  proposalId?: string | null;
  startDate: LogicalDate;
  sortOrder: number;
}

export interface NewHabitLog {
  id?: string;
  habitId: string;
  date: LogicalDate;
  value: number;
  status: HabitLogStatus;
  note?: string | null;
}

export interface HabitLogPatch {
  value?: number;
  status?: HabitLogStatus;
  note?: string | null;
}

const numberRow = z.object({ n: z.number().nullable() });
const dateCountRow = z.object({ date: z.string(), n: z.number().int() });
const CHUNK = 400;

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function toParam(field: keyof typeof COLUMNS, value: unknown): SqlParam {
  if (field === 'schedule') return JSON.stringify(value);
  if (field === 'active') return value ? 1 : 0;
  return value as SqlParam;
}

/** Habits and their logs (docs/02-data-model.md "Habits"). */
export function createHabitsRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();

  return {
    // ---- Habits ---------------------------------------------------------------------------

    /** One habit by id, deleted ones included (undo needs them). */
    async get(id: string): Promise<Habit | undefined> {
      const row = await db.selectOne('SELECT * FROM habits WHERE id = ?', [id], habitRowSchema);
      return row ? mapHabitRow(row) : undefined;
    },

    /** Live habits in manual order; archived ones only on request. */
    async list(options: { includeArchived?: boolean } = {}): Promise<Habit[]> {
      const rows = await db.select(
        `SELECT * FROM habits WHERE deleted_at IS NULL
           ${options.includeArchived ? '' : 'AND archived_at IS NULL'}
          ORDER BY sort_order, created_at`,
        [],
        habitRowSchema,
      );
      return rows.map(mapHabitRow);
    },

    async insert(input: InsertHabit): Promise<string> {
      const at = nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO habits (
           id, title, description, kind, target_value, schedule, difficulty, goal_id, skill_id,
           reminder_time, color, icon, source, proposal_id, start_date, sort_order,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.title,
          input.description ?? null,
          input.kind,
          input.targetValue,
          JSON.stringify(input.schedule),
          input.difficulty,
          input.goalId ?? null,
          input.skillId ?? null,
          input.reminderTime ?? null,
          input.color ?? null,
          input.icon ?? null,
          input.source ?? 'user',
          input.proposalId ?? null,
          input.startDate,
          input.sortOrder,
          at,
          at,
        ],
      );
      return id;
    },

    /** Writes only the given fields and bumps `updated_at`. */
    async update(id: string, patch: HabitColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${COLUMNS[field]} = ?`);
      const params = fields.map((field) => toParam(field, patch[field]));
      await db.execute(`UPDATE habits SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`, [
        ...params,
        nowIso(),
        id,
      ]);
    },

    async softDelete(id: string): Promise<void> {
      const at = nowIso();
      await db.execute('UPDATE habits SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        at,
        at,
        id,
      ]);
    },

    async restore(id: string): Promise<void> {
      await db.execute('UPDATE habits SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        nowIso(),
        id,
      ]);
    },

    async maxSortOrder(): Promise<number | null> {
      const row = await db.selectOne(
        'SELECT MAX(sort_order) AS n FROM habits WHERE deleted_at IS NULL',
        [],
        numberRow,
      );
      return row?.n ?? null;
    },

    // ---- Logs -----------------------------------------------------------------------------

    async getLog(habitId: string, date: LogicalDate): Promise<HabitLog | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM habit_logs WHERE habit_id = ? AND date = ?',
        [habitId, date],
        habitLogRowSchema,
      );
      return row ? mapHabitLogRow(row) : undefined;
    },

    /** A habit's logs, oldest first, optionally limited to a date range. */
    async listLogs(habitId: string, from?: LogicalDate, to?: LogicalDate): Promise<HabitLog[]> {
      const where = ['habit_id = ?'];
      const params: SqlParam[] = [habitId];
      if (from) {
        where.push('date >= ?');
        params.push(from);
      }
      if (to) {
        where.push('date <= ?');
        params.push(to);
      }
      const rows = await db.select(
        `SELECT * FROM habit_logs WHERE ${where.join(' AND ')} ORDER BY date`,
        params,
        habitLogRowSchema,
      );
      return rows.map(mapHabitLogRow);
    },

    /** The logs of many habits, grouped by habit and keyed by date. */
    async logsByHabit(
      habitIds: readonly string[],
      from?: LogicalDate,
    ): Promise<Map<string, Map<LogicalDate, HabitLog>>> {
      const result = new Map<string, Map<LogicalDate, HabitLog>>();
      for (const id of habitIds) result.set(id, new Map());
      for (let i = 0; i < habitIds.length; i += CHUNK) {
        const ids = habitIds.slice(i, i + CHUNK);
        const rows = await db.select(
          `SELECT * FROM habit_logs
            WHERE habit_id IN (${placeholders(ids.length)}) ${from ? 'AND date >= ?' : ''}
            ORDER BY date`,
          from ? [...ids, from] : ids,
          habitLogRowSchema,
        );
        for (const row of rows) {
          const log = mapHabitLogRow(row);
          result.get(log.habitId)?.set(log.date, log);
        }
      }
      return result;
    },

    async insertLog(input: NewHabitLog): Promise<string> {
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO habit_logs (id, habit_id, date, value, status, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, input.habitId, input.date, input.value, input.status, input.note ?? null, nowIso()],
      );
      return id;
    },

    async updateLog(id: string, patch: HabitLogPatch): Promise<void> {
      const assignments: string[] = [];
      const params: SqlParam[] = [];
      if (patch.value !== undefined) {
        assignments.push('value = ?');
        params.push(patch.value);
      }
      if (patch.status !== undefined) {
        assignments.push('status = ?');
        params.push(patch.status);
      }
      if (patch.note !== undefined) {
        assignments.push('note = ?');
        params.push(patch.note);
      }
      if (assignments.length === 0) return;
      await db.execute(`UPDATE habit_logs SET ${assignments.join(', ')} WHERE id = ?`, [
        ...params,
        id,
      ]);
    },

    async deleteLog(id: string): Promise<void> {
      await db.execute('DELETE FROM habit_logs WHERE id = ?', [id]);
    },

    /** Habit logs with status `done` per logical date, for the global active-day streak. */
    async doneCountsByDate(): Promise<Map<LogicalDate, number>> {
      const rows = await db.select(
        `SELECT l.date AS date, COUNT(*) AS n
           FROM habit_logs l JOIN habits h ON h.id = l.habit_id
          WHERE l.status = 'done' AND h.deleted_at IS NULL
          GROUP BY l.date`,
        [],
        dateCountRow,
      );
      return new Map(rows.map((row) => [row.date, row.n]));
    },

    /** Logs written on `date` with status `done`, over all live habits (day-close summary). */
    async countDoneOn(date: LogicalDate): Promise<number> {
      const row = await db.selectOne(
        `SELECT COUNT(*) AS n FROM habit_logs l JOIN habits h ON h.id = l.habit_id
          WHERE l.status = 'done' AND l.date = ? AND h.deleted_at IS NULL`,
        [date],
        numberRow,
      );
      return row?.n ?? 0;
    },
  };
}

export type HabitsRepo = ReturnType<typeof createHabitsRepo>;
