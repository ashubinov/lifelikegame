import { z } from 'zod';
import type { TaskFilter } from '@/domain/tasks/filter';
import type { Clock, LogicalDate } from '@/domain/time';
import type { Difficulty, Task, TaskNode, TaskStatus } from '@/domain/tasks/types';
import { newId } from '@/lib/id';
import type { DbExecutor, SqlParam } from '../client';
import { mapTaskRow, tagRowSchema, taskRowSchema, taskTagRowSchema } from '../schemas/task';

/** Columns `update()` may touch, by domain field name. */
const COLUMNS = {
  parentTaskId: 'parent_task_id',
  goalId: 'goal_id',
  milestoneId: 'milestone_id',
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  difficulty: 'difficulty',
  xpOverride: 'xp_override',
  estimateMinutes: 'estimate_minutes',
  scheduledDate: 'scheduled_date',
  scheduledTime: 'scheduled_time',
  durationMinutes: 'duration_minutes',
  dueDate: 'due_date',
  completedAt: 'completed_at',
  completedDate: 'completed_date',
  rolloverCount: 'rollover_count',
  sortOrder: 'sort_order',
  notePath: 'note_path',
  recurrence: 'recurrence',
  recurrenceParentId: 'recurrence_parent_id',
} as const;

export type TaskColumnPatch = {
  [K in keyof typeof COLUMNS]?: K extends keyof Task ? Task[K] : never;
};

export interface InsertTask {
  id?: string;
  parentTaskId?: string | null;
  goalId?: string | null;
  milestoneId?: string | null;
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: Task['priority'];
  difficulty?: Difficulty;
  xpOverride?: number | null;
  estimateMinutes?: number | null;
  scheduledDate?: LogicalDate | null;
  scheduledTime?: string | null;
  durationMinutes?: number | null;
  dueDate?: LogicalDate | null;
  /** Raw recurrence JSON: set on a series template only. */
  recurrence?: string | null;
  /** The template an instance belongs to. */
  recurrenceParentId?: string | null;
  source?: Task['source'];
  proposalId?: string | null;
  sortOrder: number;
  createdAt?: string;
}

export interface RolloverUpdate {
  taskId: string;
  to: LogicalDate;
  rolloverCount: number;
}

const OPEN = "('todo', 'in_progress')";
const CHUNK = 400;

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function chunks<T>(items: readonly T[], size = CHUNK): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

const dateCountRow = z.object({ date: z.string(), n: z.number().int() });
const numberRow = z.object({ n: z.number().nullable() });

export function createTasksRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();

  async function tagsFor(taskIds: readonly string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    for (const ids of chunks(taskIds)) {
      const rows = await db.select(
        `SELECT tt.task_id AS task_id, g.name AS name
           FROM task_tags tt JOIN tags g ON g.id = tt.tag_id
          WHERE tt.task_id IN (${placeholders(ids.length)})
          ORDER BY g.name`,
        ids,
        taskTagRowSchema,
      );
      for (const row of rows) {
        const list = map.get(row.task_id) ?? [];
        list.push(row.name);
        map.set(row.task_id, list);
      }
    }
    return map;
  }

  async function hydrate(sql: string, params: readonly unknown[]): Promise<Task[]> {
    const rows = await db.select(sql, params, taskRowSchema);
    const tags = await tagsFor(rows.map((row) => row.id));
    return rows.map((row) => mapTaskRow(row, tags.get(row.id) ?? []));
  }

  async function childrenOf(parentIds: readonly string[]): Promise<Map<string, Task[]>> {
    const map = new Map<string, Task[]>();
    for (const ids of chunks(parentIds)) {
      const children = await hydrate(
        `SELECT * FROM tasks
          WHERE parent_task_id IN (${placeholders(ids.length)}) AND deleted_at IS NULL
          ORDER BY sort_order, created_at`,
        ids,
      );
      for (const child of children) {
        if (child.parentTaskId === null) continue;
        const list = map.get(child.parentTaskId) ?? [];
        list.push(child);
        map.set(child.parentTaskId, list);
      }
    }
    return map;
  }

  async function withChildren(parents: Task[]): Promise<TaskNode[]> {
    const children = await childrenOf(parents.map((task) => task.id));
    return parents.map((task) => ({ ...task, children: children.get(task.id) ?? [] }));
  }

  return {
    /** One task by id, deleted ones included (undo needs them). */
    async get(id: string): Promise<Task | undefined> {
      return (await hydrate('SELECT * FROM tasks WHERE id = ?', [id]))[0];
    },

    async getMany(ids: readonly string[]): Promise<Task[]> {
      const result: Task[] = [];
      for (const part of chunks(ids)) {
        result.push(
          ...(await hydrate(
            `SELECT * FROM tasks WHERE id IN (${placeholders(part.length)})`,
            part,
          )),
        );
      }
      return result;
    },

    async insert(input: InsertTask): Promise<string> {
      const at = input.createdAt ?? nowIso();
      const id = input.id ?? newId(clock.now());
      await db.execute(
        `INSERT INTO tasks (
           id, parent_task_id, goal_id, milestone_id, title, description, status, priority,
           difficulty, xp_override, estimate_minutes, scheduled_date, scheduled_time,
           duration_minutes, due_date, recurrence, recurrence_parent_id, source, proposal_id,
           sort_order, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.parentTaskId ?? null,
          input.goalId ?? null,
          input.milestoneId ?? null,
          input.title,
          input.description ?? null,
          input.status ?? 'todo',
          input.priority ?? 1,
          input.difficulty ?? 'easy',
          input.xpOverride ?? null,
          input.estimateMinutes ?? null,
          input.scheduledDate ?? null,
          input.scheduledTime ?? null,
          input.durationMinutes ?? null,
          input.dueDate ?? null,
          input.recurrence ?? null,
          input.recurrenceParentId ?? null,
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
    async update(id: string, patch: TaskColumnPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof typeof COLUMNS)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      const assignments = fields.map((field) => `${COLUMNS[field]} = ?`);
      const params = fields.map((field) => patch[field] as SqlParam);
      await db.execute(`UPDATE tasks SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`, [
        ...params,
        nowIso(),
        id,
      ]);
    },

    async softDelete(id: string): Promise<void> {
      const at = nowIso();
      await db.execute('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        at,
        at,
        id,
      ]);
    },

    async restore(id: string): Promise<void> {
      await db.execute('UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        nowIso(),
        id,
      ]);
    },

    /** Replaces the task's tags; unknown names create tag rows (matched case-insensitively). */
    async setTags(taskId: string, names: readonly string[]): Promise<void> {
      const known = await db.select('SELECT id, name, color FROM tags', [], tagRowSchema);
      const byLower = new Map(known.map((tag) => [tag.name.toLowerCase(), tag.id]));
      const ids: string[] = [];
      for (const name of names) {
        let id = byLower.get(name.toLowerCase());
        if (id === undefined) {
          id = newId(clock.now());
          await db.execute('INSERT INTO tags (id, name) VALUES (?, ?)', [id, name]);
          byLower.set(name.toLowerCase(), id);
        }
        ids.push(id);
      }
      await db.execute('DELETE FROM task_tags WHERE task_id = ?', [taskId]);
      for (const tagId of ids) {
        await db.execute('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)', [
          taskId,
          tagId,
        ]);
      }
    },

    /** Every tag name in use by at least one live task, sorted. */
    async listUsedTags(): Promise<string[]> {
      const rows = await db.select(
        `SELECT DISTINCT g.name AS name
           FROM tags g
           JOIN task_tags tt ON tt.tag_id = g.id
           JOIN tasks t ON t.id = tt.task_id AND t.deleted_at IS NULL
          ORDER BY g.name`,
        [],
        z.object({ name: z.string() }),
      );
      return rows.map((row) => row.name);
    },

    /** Every open top-level task, with its subtasks. */
    async listOpenTopLevel(): Promise<TaskNode[]> {
      const parents = await hydrate(
        `SELECT * FROM tasks
          WHERE parent_task_id IS NULL AND deleted_at IS NULL AND status IN ${OPEN}
            AND recurrence IS NULL
          ORDER BY sort_order, created_at`,
        [],
      );
      return withChildren(parents);
    },

    /** Top-level tasks finished on a logical date, newest first, with their subtasks. */
    async listCompletedOn(date: LogicalDate): Promise<TaskNode[]> {
      const parents = await hydrate(
        `SELECT * FROM tasks
          WHERE parent_task_id IS NULL AND deleted_at IS NULL AND status = 'done'
            AND completed_date = ?
          ORDER BY completed_at DESC`,
        [date],
      );
      return withChildren(parents);
    },

    async listChildren(parentId: string): Promise<Task[]> {
      return (await childrenOf([parentId])).get(parentId) ?? [];
    },

    /**
     * Top-level tasks of a goal that are open or done (cancelled ones are left out), with their
     * subtasks, in manual order.
     */
    async listForGoal(goalId: string): Promise<TaskNode[]> {
      const parents = await hydrate(
        `SELECT * FROM tasks
          WHERE goal_id = ? AND parent_task_id IS NULL AND deleted_at IS NULL
            AND status <> 'cancelled' AND recurrence IS NULL
          ORDER BY sort_order, created_at`,
        [goalId],
      );
      return withChildren(parents);
    },

    /** Top-level tasks matching the structured part of the filter (text and sorting are in JS). */
    async search(filter: TaskFilter): Promise<TaskNode[]> {
      const where = ['parent_task_id IS NULL', 'deleted_at IS NULL', 'recurrence IS NULL'];
      const params: SqlParam[] = [];
      if (filter.status === 'open') where.push(`status IN ${OPEN}`);
      else if (filter.status !== 'all') {
        where.push('status = ?');
        params.push(filter.status);
      }
      if (filter.goalId === 'none') where.push('goal_id IS NULL');
      else if (filter.goalId) {
        where.push('goal_id = ?');
        params.push(filter.goalId);
      }
      if (filter.difficulty) {
        where.push('difficulty = ?');
        params.push(filter.difficulty);
      }
      if (filter.source) {
        where.push('source = ?');
        params.push(filter.source);
      }
      if (filter.dateFrom) {
        where.push('scheduled_date >= ?');
        params.push(filter.dateFrom);
      }
      if (filter.dateTo) {
        where.push('scheduled_date <= ?');
        params.push(filter.dateTo);
      }
      if (filter.tag) {
        where.push(
          `EXISTS (SELECT 1 FROM task_tags tt JOIN tags g ON g.id = tt.tag_id
                    WHERE tt.task_id = tasks.id AND g.name = ?)`,
        );
        params.push(filter.tag);
      }
      const parents = await hydrate(
        `SELECT * FROM tasks WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
        params,
      );
      return withChildren(parents);
    },

    /** The largest `sort_order` in use, for appending at the end. */
    async maxSortOrder(): Promise<number | null> {
      const row = await db.selectOne(
        'SELECT MAX(sort_order) AS n FROM tasks WHERE deleted_at IS NULL',
        [],
        numberRow,
      );
      return row?.n ?? null;
    },

    /** The smallest `sort_order` above `order` among top-level tasks, or `null` if none. */
    async nextTopLevelSortOrderAfter(order: number): Promise<number | null> {
      const row = await db.selectOne(
        `SELECT MIN(sort_order) AS n FROM tasks
          WHERE parent_task_id IS NULL AND deleted_at IS NULL AND sort_order > ?`,
        [order],
        numberRow,
      );
      return row?.n ?? null;
    },

    /** Same-difficulty tasks already finished on a logical date (for anti-farm). */
    async countCompletedOn(
      date: LogicalDate,
      difficulty: Difficulty,
      excludeId: string,
    ): Promise<number> {
      const row = await db.selectOne(
        `SELECT COUNT(*) AS n FROM tasks
          WHERE status = 'done' AND deleted_at IS NULL AND completed_date = ?
            AND difficulty = ? AND id <> ?`,
        [date, difficulty, excludeId],
        z.object({ n: z.number().int() }),
      );
      return row?.n ?? 0;
    },

    /** Tasks (and subtasks) finished on one logical date. */
    async countDoneOn(date: LogicalDate): Promise<number> {
      const row = await db.selectOne(
        `SELECT COUNT(*) AS n FROM tasks
          WHERE status = 'done' AND deleted_at IS NULL AND completed_date = ?`,
        [date],
        z.object({ n: z.number().int() }),
      );
      return row?.n ?? 0;
    },

    /** Finished tasks on one logical date, grouped by difficulty (for the XP preview). */
    async countDoneByDifficultyOn(date: LogicalDate): Promise<Map<Difficulty, number>> {
      const rows = await db.select(
        `SELECT difficulty, COUNT(*) AS n FROM tasks
          WHERE status = 'done' AND deleted_at IS NULL AND completed_date = ?
          GROUP BY difficulty`,
        [date],
        z.object({ difficulty: z.string(), n: z.number().int() }),
      );
      const map = new Map<Difficulty, number>();
      for (const row of rows) map.set(row.difficulty as Difficulty, row.n);
      return map;
    },

    /** Number of finished tasks per logical date, for the active-day streak. */
    async completedCountsByDate(): Promise<Map<LogicalDate, number>> {
      const rows = await db.select(
        `SELECT completed_date AS date, COUNT(*) AS n FROM tasks
          WHERE status = 'done' AND deleted_at IS NULL AND completed_date IS NOT NULL
          GROUP BY completed_date`,
        [],
        dateCountRow,
      );
      return new Map(rows.map((row) => [row.date, row.n]));
    },

    /**
     * Open tasks planned for `date` or earlier (rollover candidates). Instances of a *fixed*
     * recurring series are left where they are: the next occurrence is already on the calendar,
     * so carrying the missed one forward would only duplicate it. They stay under "Просрочено".
     */
    async listRollable(date: LogicalDate): Promise<Task[]> {
      return hydrate(
        `SELECT * FROM tasks
          WHERE status IN ${OPEN} AND deleted_at IS NULL AND recurrence IS NULL
            AND scheduled_date IS NOT NULL AND scheduled_date <= ?
            AND NOT EXISTS (
              SELECT 1 FROM tasks p
               WHERE p.id = tasks.recurrence_parent_id
                 AND CASE WHEN json_valid(p.recurrence)
                          THEN json_extract(p.recurrence, '$.mode') ELSE NULL END = 'fixed'
            )`,
        [date],
      );
    },

    // ---- Recurring series ---------------------------------------------------------------

    /** Live series templates (never shown in task lists). */
    async listTemplates(): Promise<Task[]> {
      return hydrate(
        `SELECT * FROM tasks
          WHERE recurrence IS NOT NULL AND deleted_at IS NULL
          ORDER BY created_at`,
        [],
      );
    },

    /** Live instances of a series, oldest first. */
    async listInstances(templateId: string): Promise<Task[]> {
      return hydrate(
        `SELECT * FROM tasks
          WHERE recurrence_parent_id = ? AND deleted_at IS NULL
          ORDER BY scheduled_date, created_at`,
        [templateId],
      );
    },

    /** Instances ever created for a series, deleted ones included (`count` limits the series). */
    async countInstances(templateId: string): Promise<number> {
      const row = await db.selectOne(
        'SELECT COUNT(*) AS n FROM tasks WHERE recurrence_parent_id = ?',
        [templateId],
        z.object({ n: z.number().int() }),
      );
      return row?.n ?? 0;
    },

    /** Dates that already carry a live instance of the series. */
    async instanceDates(templateId: string): Promise<LogicalDate[]> {
      const rows = await db.select(
        `SELECT DISTINCT scheduled_date AS date FROM tasks
          WHERE recurrence_parent_id = ? AND deleted_at IS NULL AND scheduled_date IS NOT NULL`,
        [templateId],
        z.object({ date: z.string() }),
      );
      return rows.map((row) => row.date);
    },

    // ---- Calendar ---------------------------------------------------------------------------

    /** Top-level tasks planned in `[from, to]` (cancelled ones left out), for the calendar. */
    async listScheduledBetween(
      from: LogicalDate,
      to: LogicalDate,
      options: { includeDone?: boolean } = {},
    ): Promise<Task[]> {
      const statuses = options.includeDone ? "('todo', 'in_progress', 'done')" : OPEN;
      return hydrate(
        `SELECT * FROM tasks
          WHERE parent_task_id IS NULL AND deleted_at IS NULL AND recurrence IS NULL
            AND status IN ${statuses} AND scheduled_date >= ? AND scheduled_date <= ?
          ORDER BY scheduled_date, scheduled_time, sort_order`,
        [from, to],
      );
    },

    /** Open top-level tasks whose deadline falls in `[from, to]` (the red flags). */
    async listDueBetween(from: LogicalDate, to: LogicalDate): Promise<Task[]> {
      return hydrate(
        `SELECT * FROM tasks
          WHERE parent_task_id IS NULL AND deleted_at IS NULL AND recurrence IS NULL
            AND status IN ${OPEN} AND due_date >= ? AND due_date <= ?
          ORDER BY due_date`,
        [from, to],
      );
    },

    /**
     * Open tasks (subtasks included) whose deadline is before `date`: the overdue penalty's
     * candidates (docs/04-gamification.md §5.1). Series templates are not tasks.
     */
    async listOverdueOpen(date: LogicalDate): Promise<Task[]> {
      return hydrate(
        `SELECT * FROM tasks
          WHERE deleted_at IS NULL AND recurrence IS NULL AND status IN ${OPEN}
            AND due_date IS NOT NULL AND due_date < ?
          ORDER BY due_date, created_at`,
        [date],
      );
    },

    async applyRollover(updates: readonly RolloverUpdate[]): Promise<void> {
      const at = nowIso();
      for (const update of updates) {
        await db.execute(
          'UPDATE tasks SET scheduled_date = ?, rollover_count = ?, updated_at = ? WHERE id = ?',
          [update.to, update.rolloverCount, at, update.taskId],
        );
      }
    },

    /** Number of open top-level tasks (cheap sanity/perf probe). */
    async countOpen(): Promise<number> {
      const row = await db.selectOne(
        `SELECT COUNT(*) AS n FROM tasks
          WHERE status IN ${OPEN} AND deleted_at IS NULL AND recurrence IS NULL`,
        [],
        z.object({ n: z.number().int() }),
      );
      return row?.n ?? 0;
    },
  };
}

export type TasksRepo = ReturnType<typeof createTasksRepo>;
