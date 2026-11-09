import { z } from 'zod';
import type { DatedAmount } from '@/domain/goals/stats';
import type { Goal, MetricLog, Milestone } from '@/domain/goals/types';
import type { PlannedRow, TaskStatRow } from '@/domain/goals/view';
import { DIFFICULTIES } from '@/domain/tasks/types';
import type { Clock, LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor, SqlParam } from '../client';
import {
  goalRowSchema,
  mapGoalRow,
  mapMetricLogRow,
  mapMilestoneRow,
  metricLogRowSchema,
  milestoneRowSchema,
} from '../schemas/goal';

/** Columns `update()` may touch, by domain field name. */
const GOAL_COLUMNS = {
  parentGoalId: 'parent_goal_id',
  areaId: 'area_id',
  title: 'title',
  description: 'description',
  why: 'why',
  status: 'status',
  priority: 'priority',
  size: 'size',
  progressMode: 'progress_mode',
  metricUnit: 'metric_unit',
  metricStart: 'metric_start',
  metricTarget: 'metric_target',
  metricCurrent: 'metric_current',
  manualProgress: 'manual_progress',
  includeSubgoals: 'include_subgoals',
  startDate: 'start_date',
  targetDate: 'target_date',
  completedAt: 'completed_at',
  color: 'color',
  icon: 'icon',
  notePath: 'note_path',
  sortOrder: 'sort_order',
} as const;

const MILESTONE_COLUMNS = {
  title: 'title',
  description: 'description',
  sortOrder: 'sort_order',
  status: 'status',
  dueDate: 'due_date',
  completedAt: 'completed_at',
  xpReward: 'xp_reward',
} as const;

export type GoalColumnPatch = {
  [K in keyof typeof GOAL_COLUMNS]?: K extends keyof Goal ? Goal[K] : never;
};
export type MilestoneColumnPatch = {
  [K in keyof typeof MILESTONE_COLUMNS]?: K extends keyof Milestone ? Milestone[K] : never;
};

export interface InsertGoal {
  id?: string;
  parentGoalId?: string | null;
  areaId?: string | null;
  title: string;
  description?: string | null;
  why?: string | null;
  priority?: Goal['priority'];
  size?: Goal['size'];
  progressMode?: Goal['progressMode'];
  metricUnit?: string | null;
  metricStart?: number | null;
  metricTarget?: number | null;
  metricCurrent?: number | null;
  manualProgress?: number | null;
  includeSubgoals?: boolean;
  startDate?: LogicalDate | null;
  targetDate?: LogicalDate | null;
  color?: string | null;
  icon?: string | null;
  source?: Goal['source'];
  proposalId?: string | null;
  sortOrder: number;
}

export interface InsertMilestone {
  id?: string;
  goalId: string;
  title: string;
  description?: string | null;
  dueDate?: LogicalDate | null;
  xpReward?: number | null;
  sortOrder: number;
}

/** A task's link to a goal, remembered so deleting a goal or milestone can be undone. */
export interface TaskLink {
  id: string;
  goalId: string | null;
  milestoneId: string | null;
}

const numberRow = z.object({ n: z.number().nullable() });
const taskLinkRow = z.object({
  id: z.string(),
  goal_id: z.string().nullable(),
  milestone_id: z.string().nullable(),
});
const statRow = z.object({
  goal_id: z.string(),
  milestone_id: z.string().nullable(),
  done: z.union([z.literal(0), z.literal(1)]),
  difficulty: z.enum(DIFFICULTIES),
  n: z.number().int(),
});
const plannedRow = z.object({
  goal_id: z.string(),
  today: z.number().int(),
  week: z.number().int(),
});
const datedRow = z.object({ date: z.string(), n: z.number() });

/** Goals, their milestones and metric logs (docs/02-data-model.md "Life areas, goals, milestones"). */
export function createGoalsRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();

  return {
    // ---- Goals -----------------------------------------------------------------------

    /** One goal by id, deleted ones included (undo needs them). */
    async get(id: string): Promise<Goal | undefined> {
      const row = await db.selectOne('SELECT * FROM goals WHERE id = ?', [id], goalRowSchema);
      return row ? mapGoalRow(row) : undefined;
    },

    /** Every goal that is not deleted, in manual order. */
    async listLive(): Promise<Goal[]> {
      const rows = await db.select(
        'SELECT * FROM goals WHERE deleted_at IS NULL ORDER BY sort_order, created_at',
        [],
        goalRowSchema,
      );
      return rows.map(mapGoalRow);
    },

    async listChildren(parentId: string): Promise<Goal[]> {
      const rows = await db.select(
        `SELECT * FROM goals WHERE parent_goal_id = ? AND deleted_at IS NULL
          ORDER BY sort_order, created_at`,
        [parentId],
        goalRowSchema,
      );
      return rows.map(mapGoalRow);
    },

    async insert(input: InsertGoal): Promise<string> {
      const at = nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO goals (
           id, parent_goal_id, area_id, title, description, why, priority, size, progress_mode,
           metric_unit, metric_start, metric_target, metric_current, manual_progress,
           include_subgoals, start_date, target_date, color, icon, source, proposal_id,
           sort_order, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.parentGoalId ?? null,
          input.areaId ?? null,
          input.title,
          input.description ?? null,
          input.why ?? null,
          input.priority ?? 1,
          input.size ?? 'medium',
          input.progressMode ?? 'tasks',
          input.metricUnit ?? null,
          input.metricStart ?? null,
          input.metricTarget ?? null,
          input.metricCurrent ?? null,
          input.manualProgress ?? null,
          input.includeSubgoals ? 1 : 0,
          input.startDate ?? null,
          input.targetDate ?? null,
          input.color ?? null,
          input.icon ?? null,
          input.source ?? 'user',
          input.proposalId ?? null,
          input.sortOrder,
          at,
          at,
        ],
      );
      return id;
    },

    /** Writes only the given fields and bumps `updated_at`. */
    async update(id: string, patch: GoalColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof GOAL_COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${GOAL_COLUMNS[field]} = ?`);
      const params = fields.map((field) => patch[field] as SqlParam);
      await db.execute(`UPDATE goals SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`, [
        ...params,
        nowIso(),
        id,
      ]);
    },

    async softDelete(id: string): Promise<void> {
      const at = nowIso();
      await db.execute('UPDATE goals SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        at,
        at,
        id,
      ]);
    },

    async restore(id: string): Promise<void> {
      await db.execute('UPDATE goals SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        nowIso(),
        id,
      ]);
    },

    /** The largest `sort_order` in use, for appending at the end. */
    async maxSortOrder(): Promise<number | null> {
      const row = await db.selectOne(
        'SELECT MAX(sort_order) AS n FROM goals WHERE deleted_at IS NULL',
        [],
        numberRow,
      );
      return row?.n ?? null;
    },

    // ---- Task links ----------------------------------------------------------------

    /** Live tasks linked to a goal (any depth), with their milestone, so a delete can be undone. */
    async linkedTasks(goalId: string): Promise<TaskLink[]> {
      const rows = await db.select(
        `SELECT id, goal_id, milestone_id FROM tasks WHERE goal_id = ? AND deleted_at IS NULL`,
        [goalId],
        taskLinkRow,
      );
      return rows.map((row) => ({
        id: row.id,
        goalId: row.goal_id,
        milestoneId: row.milestone_id,
      }));
    },

    /** Live tasks linked to a milestone. */
    async milestoneTasks(milestoneId: string): Promise<TaskLink[]> {
      const rows = await db.select(
        `SELECT id, goal_id, milestone_id FROM tasks WHERE milestone_id = ? AND deleted_at IS NULL`,
        [milestoneId],
        taskLinkRow,
      );
      return rows.map((row) => ({
        id: row.id,
        goalId: row.goal_id,
        milestoneId: row.milestone_id,
      }));
    },

    /** Points tasks at a goal/milestone (or clears the link with `null`). */
    async setTaskLinks(links: readonly TaskLink[]): Promise<void> {
      const at = nowIso();
      for (const link of links) {
        await db.execute(
          'UPDATE tasks SET goal_id = ?, milestone_id = ?, updated_at = ? WHERE id = ?',
          [link.goalId, link.milestoneId, at, link.id],
        );
      }
    },

    // ---- Milestones ---------------------------------------------------------------------

    async getMilestone(id: string): Promise<Milestone | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM milestones WHERE id = ?',
        [id],
        milestoneRowSchema,
      );
      return row ? mapMilestoneRow(row) : undefined;
    },

    /** The live milestones of one goal, in manual order. */
    async listMilestones(goalId: string): Promise<Milestone[]> {
      const rows = await db.select(
        `SELECT * FROM milestones WHERE goal_id = ? AND deleted_at IS NULL
          ORDER BY sort_order, created_at`,
        [goalId],
        milestoneRowSchema,
      );
      return rows.map(mapMilestoneRow);
    },

    /** Live milestones of every live goal. */
    async listAllMilestones(): Promise<Milestone[]> {
      const rows = await db.select(
        `SELECT m.* FROM milestones m JOIN goals g ON g.id = m.goal_id
          WHERE m.deleted_at IS NULL AND g.deleted_at IS NULL
          ORDER BY m.sort_order, m.created_at`,
        [],
        milestoneRowSchema,
      );
      return rows.map(mapMilestoneRow);
    },

    async insertMilestone(input: InsertMilestone): Promise<string> {
      const at = nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO milestones (
           id, goal_id, title, description, sort_order, due_date, xp_reward, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.goalId,
          input.title,
          input.description ?? null,
          input.sortOrder,
          input.dueDate ?? null,
          input.xpReward ?? null,
          at,
          at,
        ],
      );
      return id;
    },

    async updateMilestone(id: string, patch: MilestoneColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof MILESTONE_COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${MILESTONE_COLUMNS[field]} = ?`);
      const params = fields.map((field) => patch[field] as SqlParam);
      await db.execute(
        `UPDATE milestones SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`,
        [...params, nowIso(), id],
      );
    },

    async softDeleteMilestone(id: string): Promise<void> {
      const at = nowIso();
      await db.execute('UPDATE milestones SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        at,
        at,
        id,
      ]);
    },

    async restoreMilestone(id: string): Promise<void> {
      await db.execute('UPDATE milestones SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        nowIso(),
        id,
      ]);
    },

    async maxMilestoneSortOrder(goalId: string): Promise<number | null> {
      const row = await db.selectOne(
        'SELECT MAX(sort_order) AS n FROM milestones WHERE goal_id = ? AND deleted_at IS NULL',
        [goalId],
        numberRow,
      );
      return row?.n ?? null;
    },

    // ---- Metric logs -------------------------------------------------------------------

    async insertMetricLog(
      goalId: string,
      value: number,
      note: string | null,
      id: string = newId(clock.now()),
    ): Promise<string> {
      await db.execute(
        'INSERT INTO goal_metric_logs (id, goal_id, value, note, logged_at) VALUES (?, ?, ?, ?, ?)',
        [id, goalId, value, note, nowIso()],
      );
      return id;
    },

    async getMetricLog(id: string): Promise<MetricLog | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM goal_metric_logs WHERE id = ?',
        [id],
        metricLogRowSchema,
      );
      return row ? mapMetricLogRow(row) : undefined;
    },

    /** Oldest first, for charts. */
    async listMetricLogs(goalId: string): Promise<MetricLog[]> {
      const rows = await db.select(
        'SELECT * FROM goal_metric_logs WHERE goal_id = ? ORDER BY logged_at, id',
        [goalId],
        metricLogRowSchema,
      );
      return rows.map(mapMetricLogRow);
    },

    async deleteMetricLog(id: string): Promise<void> {
      await db.execute('DELETE FROM goal_metric_logs WHERE id = ?', [id]);
    },

    /** The most recent logged value of a goal, if any. */
    async latestMetricValue(goalId: string): Promise<number | null> {
      const row = await db.selectOne(
        `SELECT value AS n FROM goal_metric_logs WHERE goal_id = ?
          ORDER BY logged_at DESC, id DESC LIMIT 1`,
        [goalId],
        numberRow,
      );
      return row?.n ?? null;
    },

    // ---- Statistics ------------------------------------------------------------------------

    /**
     * Top-level, non-cancelled tasks per goal / milestone / done / difficulty (subtasks count
     * through their parents only).
     */
    async taskStatRows(): Promise<TaskStatRow[]> {
      const rows = await db.select(
        `SELECT goal_id, milestone_id, (status = 'done') AS done, difficulty, COUNT(*) AS n
           FROM tasks
          WHERE goal_id IS NOT NULL AND parent_task_id IS NULL AND deleted_at IS NULL
            AND status <> 'cancelled' AND recurrence IS NULL
          GROUP BY goal_id, milestone_id, (status = 'done'), difficulty`,
        [],
        statRow,
      );
      return rows.map((row) => ({
        goalId: row.goal_id,
        milestoneId: row.milestone_id,
        done: row.done === 1,
        difficulty: row.difficulty,
        count: row.n,
      }));
    },

    /** Open tasks per goal planned for `today` and for `today … weekEnd`. */
    async plannedRows(today: LogicalDate, weekEnd: LogicalDate): Promise<PlannedRow[]> {
      const rows = await db.select(
        `SELECT goal_id, SUM(scheduled_date = ?) AS today, COUNT(*) AS week
           FROM tasks
          WHERE goal_id IS NOT NULL AND parent_task_id IS NULL AND deleted_at IS NULL
            AND status IN ('todo', 'in_progress') AND recurrence IS NULL
            AND scheduled_date >= ? AND scheduled_date <= ?
          GROUP BY goal_id`,
        [today, today, weekEnd],
        plannedRow,
      );
      return rows.map((row) => ({ goalId: row.goal_id, today: row.today, week: row.week }));
    },

    /** Tasks finished per logical date (top-level tasks of the goal). */
    async doneCountsByDate(goalId: string): Promise<DatedAmount[]> {
      const rows = await db.select(
        `SELECT completed_date AS date, COUNT(*) AS n FROM tasks
          WHERE goal_id = ? AND status = 'done' AND deleted_at IS NULL
            AND parent_task_id IS NULL AND completed_date IS NOT NULL
          GROUP BY completed_date ORDER BY completed_date`,
        [goalId],
        datedRow,
      );
      return rows.map((row) => ({ date: row.date, amount: row.n }));
    },

    /** Profile XP the goal has earned per logical date: its tasks, milestones and completion. */
    async xpByDate(goalId: string): Promise<DatedAmount[]> {
      const rows = await db.select(
        `SELECT logical_date AS date, SUM(amount) AS n FROM (
           SELECT e.logical_date, e.amount FROM xp_events e
             JOIN tasks t ON e.source_type = 'task' AND e.source_id = t.id
            WHERE t.goal_id = ? AND e.reverted_at IS NULL AND e.counts_for_profile = 1
           UNION ALL
           SELECT e.logical_date, e.amount FROM xp_events e
             JOIN milestones m ON e.source_type = 'milestone' AND e.source_id = m.id
            WHERE m.goal_id = ? AND e.reverted_at IS NULL AND e.counts_for_profile = 1
           UNION ALL
           SELECT e.logical_date, e.amount FROM xp_events e
            WHERE e.source_type = 'goal' AND e.source_id = ?
              AND e.reverted_at IS NULL AND e.counts_for_profile = 1
         ) GROUP BY logical_date ORDER BY logical_date`,
        [goalId, goalId, goalId],
        datedRow,
      );
      return rows.map((row) => ({ date: row.date, amount: row.n }));
    },
  };
}

export type GoalsRepo = ReturnType<typeof createGoalsRepo>;
