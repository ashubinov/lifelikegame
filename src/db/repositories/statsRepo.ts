import { z } from 'zod';
import { XP_REASONS } from '@/domain/gamification/events';
import type {
  CompletionRow,
  GoalSnapshotRow,
  ReviewRow,
  TaskDayRow,
  TimeRow,
  XpDayReasonRow,
} from '@/domain/stats/types';
import type { LogicalDate } from '@/domain/time';
import type { DbExecutor } from '../client';

const CHUNK = 400;

const xpRow = z.object({
  date: z.string(),
  reason: z.enum(XP_REASONS),
  total: z.number().int(),
});
const totalRow = z.object({ total: z.number().nullable() });
const dateCount = z.object({ date: z.string(), n: z.number().int() });
const completionRow = z.object({ completed_at: z.string(), completed_date: z.string() });
const snapshotRow = z.object({ date: z.string(), payload: z.string() });
const reviewRow = z.object({
  date: z.string(),
  mood: z.number().int().nullable(),
  energy: z.number().int().nullable(),
});
const doneTaskRow = z.object({
  id: z.string(),
  goal_id: z.string().nullable(),
  area_id: z.string().nullable(),
  estimate_minutes: z.number().nullable(),
  duration_minutes: z.number().nullable(),
});
const focusTaskRow = z.object({ task_id: z.string(), minutes: z.number().nullable() });
const taskGoalRow = z.object({
  id: z.string(),
  goal_id: z.string().nullable(),
  area_id: z.string().nullable(),
});
const taskSkillRow = z.object({ task_id: z.string(), skill_id: z.string(), weight: z.number() });
const orphanFocusRow = z.object({
  skill_id: z.string().nullable(),
  minutes: z.number().nullable(),
});
const skillTotalRow = z.object({ skill_id: z.string(), total: z.number() });
const firstRow = z.object({ date: z.string().nullable() });

/** The half-open instant range `[start, end)` of a stretch of logical days, as ISO strings. */
export interface InstantRange {
  start: string;
  end: string;
}

/**
 * Aggregated read-only queries for the Stats page and the dashboard widgets
 * (docs/features/stats-and-dashboard.md "Data access"). Everything is grouped in SQL by
 * `logical_date`; the repository returns plain rows and the pure builders in `domain/stats`
 * shape them. Statements run one after another on purpose (see docs/decisions.md, M3).
 */
export function createStatsRepo(db: DbExecutor) {
  /** Top-level, live, finished tasks (subtasks are steps; recurring templates never finish). */
  const DONE_TASK = `status = 'done' AND deleted_at IS NULL AND parent_task_id IS NULL`;

  return {
    /** Profile XP per day and reason; reverted events are left out. */
    async xpByDayReason(from: LogicalDate, to: LogicalDate): Promise<XpDayReasonRow[]> {
      const rows = await db.select(
        `SELECT logical_date AS date, reason, SUM(amount) AS total FROM xp_events
          WHERE reverted_at IS NULL AND counts_for_profile = 1 AND logical_date BETWEEN ? AND ?
          GROUP BY logical_date, reason
          ORDER BY logical_date`,
        [from, to],
        xpRow,
      );
      return rows;
    },

    /** Profile XP held before `date` (the start of a cumulative line). */
    async xpTotalBefore(date: LogicalDate): Promise<number> {
      const row = await db.selectOne(
        `SELECT SUM(amount) AS total FROM xp_events
          WHERE reverted_at IS NULL AND counts_for_profile = 1 AND logical_date < ?`,
        [date],
        totalRow,
      );
      return row?.total ?? 0;
    },

    /**
     * Per logical date: tasks finished that day, tasks still open and planned for it, and tasks
     * the day's closing carried on to the next one. Days with none of them are absent.
     */
    async taskDayRows(from: LogicalDate, to: LogicalDate): Promise<TaskDayRow[]> {
      const done = await db.select(
        `SELECT completed_date AS date, COUNT(*) AS n FROM tasks
          WHERE ${DONE_TASK} AND completed_date BETWEEN ? AND ?
          GROUP BY completed_date`,
        [from, to],
        dateCount,
      );
      const open = await db.select(
        `SELECT scheduled_date AS date, COUNT(*) AS n FROM tasks
          WHERE status IN ('todo', 'in_progress') AND deleted_at IS NULL
            AND parent_task_id IS NULL AND recurrence IS NULL
            AND scheduled_date BETWEEN ? AND ?
          GROUP BY scheduled_date`,
        [from, to],
        dateCount,
      );
      const rolled = await db.select(
        `SELECT date, COALESCE(json_extract(summary, '$.rolledOver'), 0) AS n FROM day_closures
          WHERE date BETWEEN ? AND ?`,
        [from, to],
        dateCount,
      );
      const byDate = new Map<LogicalDate, TaskDayRow>();
      const row = (date: LogicalDate): TaskDayRow => {
        let entry = byDate.get(date);
        if (!entry) {
          entry = { date, done: 0, open: 0, rolled: 0 };
          byDate.set(date, entry);
        }
        return entry;
      };
      for (const item of done) row(item.date).done = item.n;
      for (const item of open) row(item.date).open = item.n;
      for (const item of rolled) if (item.n > 0) row(item.date).rolled = item.n;
      return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    },

    /** When tasks were finished (for the weekday × hour grid). */
    async completions(from: LogicalDate, to: LogicalDate): Promise<CompletionRow[]> {
      const rows = await db.select(
        `SELECT completed_at, completed_date FROM tasks
          WHERE ${DONE_TASK} AND completed_at IS NOT NULL AND completed_date BETWEEN ? AND ?`,
        [from, to],
        completionRow,
      );
      return rows.map((row) => ({
        completedAt: row.completed_at,
        completedDate: row.completed_date,
      }));
    },

    /** Tracked focus minutes of sessions that started inside the instant range. */
    async focusMinutes(range: InstantRange): Promise<number> {
      const row = await db.selectOne(
        `SELECT SUM(actual_minutes) AS total FROM focus_sessions
          WHERE ended_at IS NOT NULL AND started_at >= ? AND started_at < ?`,
        [range.start, range.end],
        totalRow,
      );
      return row?.total ?? 0;
    },

    async goalsCompleted(range: InstantRange): Promise<number> {
      const row = await db.selectOne(
        `SELECT COUNT(*) AS total FROM goals
          WHERE deleted_at IS NULL AND completed_at >= ? AND completed_at < ?`,
        [range.start, range.end],
        totalRow,
      );
      return row?.total ?? 0;
    },

    async achievementsUnlocked(range: InstantRange): Promise<number> {
      const row = await db.selectOne(
        `SELECT COUNT(*) AS total FROM achievements
          WHERE deleted_at IS NULL AND unlocked_at >= ? AND unlocked_at < ?`,
        [range.start, range.end],
        totalRow,
      );
      return row?.total ?? 0;
    },

    /**
     * Where the time went: every task finished in the range stands for its tracked focus minutes
     * (or its estimate when it has none), plus focus time on tasks that are not finished and on no
     * task at all. Each row carries the goal, the area and the skills for the three groupings.
     */
    async timeRows(from: LogicalDate, to: LogicalDate, range: InstantRange): Promise<TimeRow[]> {
      const done = await db.select(
        `SELECT t.id, t.goal_id, g.area_id, t.estimate_minutes, t.duration_minutes
           FROM tasks t LEFT JOIN goals g ON g.id = t.goal_id
          WHERE t.status = 'done' AND t.deleted_at IS NULL AND t.parent_task_id IS NULL
            AND t.completed_date BETWEEN ? AND ?`,
        [from, to],
        doneTaskRow,
      );
      const focus = await db.select(
        `SELECT task_id, SUM(actual_minutes) AS minutes FROM focus_sessions
          WHERE task_id IS NOT NULL AND ended_at IS NOT NULL AND started_at >= ? AND started_at < ?
          GROUP BY task_id`,
        [range.start, range.end],
        focusTaskRow,
      );
      const focusMinutes = new Map(focus.map((row) => [row.task_id, row.minutes ?? 0]));

      const base = new Map<
        string,
        { goalId: string | null; areaId: string | null; minutes: number }
      >();
      for (const task of done) {
        const tracked = focusMinutes.get(task.id) ?? 0;
        base.set(task.id, {
          goalId: task.goal_id,
          areaId: task.area_id,
          minutes: tracked > 0 ? tracked : (task.estimate_minutes ?? task.duration_minutes ?? 0),
        });
      }
      // Focus time on tasks that are not finished in the range still happened.
      const extra = [...focusMinutes.keys()].filter((id) => !base.has(id));
      for (let i = 0; i < extra.length; i += CHUNK) {
        const ids = extra.slice(i, i + CHUNK);
        const rows = await db.select(
          `SELECT t.id, t.goal_id, g.area_id FROM tasks t LEFT JOIN goals g ON g.id = t.goal_id
            WHERE t.id IN (${ids.map(() => '?').join(', ')})`,
          ids,
          taskGoalRow,
        );
        for (const row of rows) {
          base.set(row.id, {
            goalId: row.goal_id,
            areaId: row.area_id,
            minutes: focusMinutes.get(row.id) ?? 0,
          });
        }
      }

      const skillsByTask = new Map<string, { id: string; weight: number }[]>();
      const taskIds = [...base.keys()];
      for (let i = 0; i < taskIds.length; i += CHUNK) {
        const ids = taskIds.slice(i, i + CHUNK);
        const rows = await db.select(
          `SELECT task_id, skill_id, weight FROM task_skills
            WHERE task_id IN (${ids.map(() => '?').join(', ')})`,
          ids,
          taskSkillRow,
        );
        for (const row of rows) {
          const list = skillsByTask.get(row.task_id) ?? [];
          list.push({ id: row.skill_id, weight: row.weight });
          skillsByTask.set(row.task_id, list);
        }
      }

      const result: TimeRow[] = [...base.entries()].map(([id, row]) => ({
        ...row,
        skills: skillsByTask.get(id) ?? [],
      }));

      const orphans = await db.select(
        `SELECT skill_id, SUM(actual_minutes) AS minutes FROM focus_sessions
          WHERE task_id IS NULL AND ended_at IS NOT NULL AND started_at >= ? AND started_at < ?
          GROUP BY skill_id`,
        [range.start, range.end],
        orphanFocusRow,
      );
      for (const row of orphans) {
        result.push({
          goalId: null,
          areaId: null,
          minutes: row.minutes ?? 0,
          skills: row.skill_id ? [{ id: row.skill_id, weight: 1 }] : [],
        });
      }
      return result;
    },

    /** Daily goal progress snapshots written at day close (`goal.progress_snapshot`). */
    async goalSnapshots(from: LogicalDate, to: LogicalDate): Promise<GoalSnapshotRow[]> {
      const rows = await db.select(
        `SELECT logical_date AS date, payload FROM activity_log
          WHERE type = 'goal.progress_snapshot' AND logical_date BETWEEN ? AND ?
          ORDER BY logical_date, created_at`,
        [from, to],
        snapshotRow,
      );
      const byDate = new Map<LogicalDate, Record<string, number>>();
      for (const row of rows) {
        try {
          const parsed = z
            .object({ goals: z.record(z.string(), z.number()) })
            .parse(JSON.parse(row.payload));
          // A later snapshot of the same day replaces the earlier one.
          byDate.set(row.date, parsed.goals);
        } catch {
          // A damaged snapshot is just a gap in the chart.
        }
      }
      return [...byDate.entries()].map(([date, goals]) => ({ date, goals }));
    },

    /** Mood and energy of the daily reviews. */
    async reviews(from: LogicalDate, to: LogicalDate): Promise<ReviewRow[]> {
      return db.select(
        `SELECT period_start AS date, mood, energy FROM reviews
          WHERE type = 'daily' AND period_start BETWEEN ? AND ? AND (mood IS NOT NULL OR energy IS NOT NULL)
          ORDER BY period_start`,
        [from, to],
        reviewRow,
      );
    },

    /** XP of every skill up to and including `date`. */
    async skillXpUpTo(date: LogicalDate): Promise<Map<string, number>> {
      const rows = await db.select(
        `SELECT skill_id, SUM(amount) AS total FROM xp_events
          WHERE skill_id IS NOT NULL AND reverted_at IS NULL AND logical_date <= ?
          GROUP BY skill_id`,
        [date],
        skillTotalRow,
      );
      return new Map(rows.map((row) => [row.skill_id, row.total]));
    },

    /** The earliest day anything was recorded on, or `null` for an empty installation. */
    async firstActivityDate(): Promise<LogicalDate | null> {
      const row = await db.selectOne(
        `SELECT MIN(d) AS date FROM (
           SELECT MIN(logical_date) AS d FROM xp_events
           UNION ALL SELECT MIN(completed_date) FROM tasks WHERE completed_date IS NOT NULL
           UNION ALL SELECT MIN(date) FROM habit_logs
           UNION ALL SELECT MIN(date) FROM day_closures
         )`,
        [],
        firstRow,
      );
      return row?.date ?? null;
    },
  };
}

export type StatsRepo = ReturnType<typeof createStatsRepo>;
