/**
 * Task actions (docs/01-architecture.md §2): load state through repositories, let the pure
 * domain compute the consequences, persist everything in ONE transaction, then announce the
 * result on the bus. Every action that makes sense to take back records an undo entry.
 *
 * Built from injected dependencies so tests can drive it with a fake clock and an in-memory
 * database; `actions.ts` binds the real ones.
 */
import type { Repositories, TxRepositories } from '@/db/instance';
import { cosmeticsUnlockedByLevels } from '@/domain/cosmetics/catalog';
import { detectLevelUp, type LevelUp } from '@/domain/gamification/levels';
import { computeTaskXp, type TaskXpBreakdown } from '@/domain/gamification/xp';
import { computeStreak, streakBefore } from '@/domain/gamification/streak';
import type { Settings } from '@/domain/settings/schema';
import { normalizeLinks, type SkillLink } from '@/domain/skills/types';
import { computeReorder, orderAfter, type OrderedItem } from '@/domain/tasks/ordering';
import {
  DEFAULT_SUBTASK_DIFFICULTY,
  isOpen,
  newTaskSchema,
  sanitizeSchedule,
  taskPatchSchema,
  type NewTaskInput,
  type Task,
  type TaskPatch,
  type TaskStatus,
} from '@/domain/tasks/types';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import { levelCurveFromSettings, xpRulesFromSettings } from '../gamification/rules';
import {
  announceSkillAward,
  awardSkillShares,
  NO_SKILL_AWARD,
  type SkillAwardResult,
} from '../gamification/skillAward';
import { loadActiveDays, withExtraAction } from '../gamification/streakData';
import { assertSkillsLinkable } from '../skills/links';
import { retractNextInstance, spawnNextInstance } from './recurrenceOps';

export type TaskErrorCode =
  | 'not_found'
  | 'invalid_parent'
  | 'not_open'
  | 'goal_not_found'
  | 'milestone_not_found'
  | 'milestone_mismatch';

export class TaskError extends Error {
  constructor(
    readonly code: TaskErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TaskError';
  }
}

export interface TaskServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
}

export interface ActionOptions {
  /** Set to `false` for the redo/undo closures themselves, so they do not record entries. */
  record?: boolean;
}

export interface CompleteResult {
  /** `false` when the task was not open (nothing happened). */
  changed: boolean;
  task: Task;
  xp: number;
  breakdown: TaskXpBreakdown | null;
  levelUp: LevelUp | null;
  totalXp: number;
}

export interface UncompleteResult {
  changed: boolean;
  task: Task;
  xpReverted: number;
  totalXp: number;
}

type ColumnChanges = Parameters<TxRepositories['tasks']['update']>[1];

/** Statuses a user can pick directly (done goes through `completeTask`). */
export type SettableStatus = Exclude<TaskStatus, 'done'>;

export function createTaskService(deps: TaskServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, undo } = deps;

  const todayOf = (): LogicalDate =>
    getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);

  async function requireTask(r: Pick<TxRepositories, 'tasks'>, id: string): Promise<Task> {
    const task = await r.tasks.get(id);
    if (task?.deletedAt === null) return task;
    throw new TaskError('not_found', `Task ${id} not found`);
  }

  /**
   * The skills a finished task feeds: its own, or — for a subtask without any — its parent's
   * (docs/04-gamification.md §1.2).
   */
  async function skillLinksFor(
    r: Pick<TxRepositories, 'skills' | 'tasks'>,
    task: Task,
  ): Promise<SkillLink[]> {
    const own = (await r.skills.taskSkills([task.id])).get(task.id) ?? [];
    if (own.length > 0 || task.parentTaskId === null) return own;
    return (await r.skills.taskSkills([task.parentTaskId])).get(task.parentTaskId) ?? [];
  }

  /**
   * Invariant 2 (docs/02-data-model.md): a task's milestone belongs to the task's goal.
   * Resolves the goal/milestone a task should end up with:
   *  - a milestone picked without a goal brings its goal along;
   *  - a milestone picked together with a different goal is rejected;
   *  - a goal changed away from the current milestone's goal drops the milestone;
   *  - no goal means no milestone.
   * Every referenced goal/milestone must exist and not be deleted.
   */
  async function resolveGoalLinks(
    r: Pick<TxRepositories, 'goals'>,
    current: { goalId: string | null; milestoneId: string | null },
    requested: { goalId?: string | null; milestoneId?: string | null },
  ): Promise<{ goalId: string | null; milestoneId: string | null }> {
    const goalGiven = requested.goalId !== undefined;
    const milestoneGiven = requested.milestoneId !== undefined;
    let goalId = goalGiven ? requested.goalId : current.goalId;
    let milestoneId = milestoneGiven ? requested.milestoneId : current.milestoneId;

    if (goalGiven && goalId) {
      const goal = await r.goals.get(goalId);
      if (goal?.deletedAt !== null)
        throw new TaskError('goal_not_found', `Goal ${goalId} not found`);
    }
    if (milestoneId) {
      const milestone = await r.goals.getMilestone(milestoneId);
      if (milestone?.deletedAt !== null) {
        if (milestoneGiven) {
          throw new TaskError('milestone_not_found', `Milestone ${milestoneId} not found`);
        }
        milestoneId = null; // a stale link to a deleted milestone is simply dropped
      } else if (milestoneGiven) {
        if (!goalGiven || goalId === null || goalId === undefined) goalId = milestone.goalId;
        else if (goalId !== milestone.goalId) {
          throw new TaskError('milestone_mismatch', 'The milestone belongs to another goal');
        }
      } else if (goalId !== milestone.goalId) {
        milestoneId = null;
      }
    }
    if (!goalId) milestoneId = null;
    return { goalId: goalId ?? null, milestoneId: milestoneId ?? null };
  }

  // ---- Create ----------------------------------------------------------------------------

  async function createTask(input: NewTaskInput, options: ActionOptions = {}): Promise<Task> {
    const parsed = newTaskSchema.parse(input);
    // A new task without a date has no time either, whether the date was omitted or null.
    const valid = sanitizeSchedule({ ...parsed, scheduledDate: parsed.scheduledDate ?? null });
    const settings = getSettings();

    const task = await repos.inTx(async (r) => {
      let parent: Task | undefined;
      if (valid.parentTaskId) {
        parent = await requireTask(r, valid.parentTaskId);
        if (parent.parentTaskId !== null) {
          throw new TaskError('invalid_parent', 'Subtasks cannot have subtasks');
        }
      }
      const links = await resolveGoalLinks(
        r,
        { goalId: null, milestoneId: null },
        { goalId: valid.goalId, milestoneId: valid.milestoneId },
      );
      const sortOrder = orderAfter(await r.tasks.maxSortOrder());
      const id = await r.tasks.insert({
        ...valid,
        ...links,
        difficulty:
          valid.difficulty ??
          (parent ? DEFAULT_SUBTASK_DIFFICULTY : settings['tasks.default_difficulty']),
        sortOrder,
      });
      if (valid.tags && valid.tags.length > 0) await r.tasks.setTags(id, valid.tags);
      if (valid.skills && valid.skills.length > 0) {
        const links = normalizeLinks(valid.skills);
        await assertSkillsLinkable(
          r,
          settings,
          links.map((link) => link.skillId),
        );
        await r.skills.setTaskSkills(id, links);
      }
      return requireTask(r, id);
    });

    bus.emit({ type: 'task.created', taskId: task.id, parentTaskId: task.parentTaskId });
    if (valid.skills && valid.skills.length > 0) bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      undo.push({
        kind: 'task_created',
        params: { title: task.title },
        undo: () => deleteTask(task.id, { record: false }),
        redo: () => restoreTask(task.id, { record: false }),
      });
    }
    return task;
  }

  // ---- Edit -----------------------------------------------------------------------------------

  /** Writes columns and (optionally) tags in one transaction; shared by edit and its undo/redo. */
  async function writeChanges(id: string, columns: ColumnChanges, tags?: string[]): Promise<void> {
    await repos.inTx(async (r) => {
      await requireTask(r, id);
      await r.tasks.update(id, columns);
      if (tags) await r.tasks.setTags(id, tags);
    });
    bus.emit({ type: 'task.updated', taskId: id });
  }

  async function updateTask(
    id: string,
    patch: TaskPatch,
    options: ActionOptions = {},
  ): Promise<Task> {
    const valid = taskPatchSchema.parse(patch);
    const { tags, ...fields } = valid;

    const { before, forward, inverse, tagChange } = await repos.inTx(async (r) => {
      const current = await requireTask(r, id);
      const forwardColumns: Record<string, unknown> = {};
      const inverseColumns: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(fields)) {
        // zod keeps keys the caller passed as `undefined`; those mean "leave unchanged".
        const value: unknown = rawValue;
        const previous = current[key as keyof Task];
        if (value !== undefined && value !== previous) {
          forwardColumns[key] = value;
          inverseColumns[key] = previous;
        }
      }

      // A time without a date means nothing: clearing the date clears the time too.
      const nextDate =
        'scheduledDate' in forwardColumns ? forwardColumns.scheduledDate : current.scheduledDate;
      const nextTime =
        'scheduledTime' in forwardColumns ? forwardColumns.scheduledTime : current.scheduledTime;
      if (nextDate === null && nextTime !== null) {
        forwardColumns.scheduledTime = null;
        inverseColumns.scheduledTime = current.scheduledTime;
      }
      // Moving a task by hand starts its carry-over count afresh.
      if ('scheduledDate' in forwardColumns && current.rolloverCount > 0) {
        forwardColumns.rolloverCount = 0;
        inverseColumns.rolloverCount = current.rolloverCount;
      }

      // Goal and milestone are validated together and changed together (invariant 2).
      if (fields.goalId !== undefined || fields.milestoneId !== undefined) {
        const links = await resolveGoalLinks(r, current, {
          goalId: fields.goalId,
          milestoneId: fields.milestoneId,
        });
        for (const key of ['goalId', 'milestoneId'] as const) {
          if (links[key] !== current[key]) {
            forwardColumns[key] = links[key];
            inverseColumns[key] = current[key];
          } else {
            Reflect.deleteProperty(forwardColumns, key);
            Reflect.deleteProperty(inverseColumns, key);
          }
        }
      }

      const tagsChanged =
        tags !== undefined &&
        JSON.stringify([...tags].sort()) !== JSON.stringify([...current.tags].sort());
      if (Object.keys(forwardColumns).length > 0) await r.tasks.update(id, forwardColumns);
      if (tagsChanged) await r.tasks.setTags(id, tags);
      return {
        before: current,
        forward: forwardColumns,
        inverse: inverseColumns,
        tagChange: tagsChanged ? { next: tags, previous: current.tags } : null,
      };
    });

    const changed = Object.keys(forward).length > 0 || tagChange !== null;
    if (changed) {
      bus.emit({ type: 'task.updated', taskId: id });
      if (options.record !== false) {
        undo.push({
          kind: 'task_edited',
          params: { title: before.title },
          undo: () => writeChanges(id, inverse, tagChange?.previous),
          redo: () => writeChanges(id, forward, tagChange?.next),
        });
      }
    }
    return repos.inTx((r) => requireTask(r, id));
  }

  // ---- Complete / uncomplete ------------------------------------------------------------------

  async function completeInternal(id: string): Promise<CompleteResult> {
    const settings = getSettings();
    const now = clock.now();
    const logicalDate = getLogicalDate(now, settings['general.day_start_hour'], timeZone);

    const outcome = await repos.inTx(
      async (
        r,
      ): Promise<
        CompleteResult & {
          allSubtasksDone: boolean;
          spawnedId: string | null;
          skillAward: SkillAwardResult;
        }
      > => {
        const task = await requireTask(r, id);
        if (!isOpen(task)) {
          const totalXp = await r.xp.totalProfileXp();
          return {
            changed: false,
            task,
            xp: 0,
            breakdown: null,
            levelUp: null,
            totalXp,
            allSubtasksDone: false,
            spawnedId: null,
            skillAward: NO_SKILL_AWARD,
          };
        }

        const days = await loadActiveDays(r, settings);
        const breakdown = computeTaskXp(
          {
            difficulty: task.difficulty,
            xpOverride: task.xpOverride,
            dueDate: task.dueDate,
            completedDate: logicalDate,
            streakDays: streakBefore(days.active, logicalDate),
            sameDifficultyDoneToday: await r.tasks.countCompletedOn(
              logicalDate,
              task.difficulty,
              id,
            ),
          },
          xpRulesFromSettings(settings),
        );

        await r.tasks.update(id, {
          status: 'done',
          completedAt: now.toISOString(),
          completedDate: logicalDate,
        });

        // `after_completion` series: the next instance appears the moment this one is finished.
        const spawnedId = await spawnNextInstance(r, task, logicalDate);

        const totalBefore = await r.xp.totalProfileXp();
        if (breakdown.amount > 0) {
          await r.xp.insert({
            amount: breakdown.amount,
            reason: task.parentTaskId === null ? 'task' : 'subtask',
            sourceType: 'task',
            sourceId: id,
            logicalDate,
            meta: { ...breakdown },
          });
        }
        const totalXp = totalBefore + breakdown.amount;

        // The skills the task is linked to get their share on top of the profile XP.
        const skillAward = await awardSkillShares(r, settings, {
          amount: breakdown.amount,
          reason: task.parentTaskId === null ? 'task' : 'subtask',
          sourceType: 'task',
          sourceId: id,
          logicalDate,
          links: await skillLinksFor(r, task),
          meta: { difficulty: task.difficulty },
        });

        const levelUp = detectLevelUp(totalBefore, totalXp, {
          curve: levelCurveFromSettings(settings),
          highestLevelEver: await r.xp.highestLevelReached(),
          allowDelevel: settings['gamification.allow_delevel'],
        });
        if (levelUp) for (const level of levelUp.levels) await r.xp.recordLevelUp(level, totalXp);

        // Keep the cached best streak up to date (it is only ever raised).
        const streak = computeStreak(withExtraAction(days, logicalDate, settings), logicalDate);
        const profile = await r.profile.get();
        if (streak.best > profile.bestStreak) await r.profile.update({ bestStreak: streak.best });

        let allSubtasksDone = false;
        if (task.parentTaskId !== null) {
          const parent = await r.tasks.get(task.parentTaskId);
          if (parent?.deletedAt === null && isOpen(parent)) {
            const siblings = (await r.tasks.listChildren(parent.id)).filter(
              (s) => s.status !== 'cancelled',
            );
            allSubtasksDone =
              siblings.length > 0 && siblings.every((s) => s.id === id || s.status === 'done');
          }
        }

        return {
          changed: true,
          task: await requireTask(r, id),
          xp: breakdown.amount,
          breakdown,
          levelUp,
          totalXp,
          allSubtasksDone,
          spawnedId,
          skillAward,
        };
      },
    );

    if (outcome.changed) {
      const { task } = outcome;
      if (outcome.spawnedId) {
        bus.emit({ type: 'task.created', taskId: outcome.spawnedId, parentTaskId: null });
      }
      bus.emit({
        type: 'task.completed',
        taskId: id,
        parentTaskId: task.parentTaskId,
        xp: outcome.xp,
        logicalDate,
        allSubtasksDone: outcome.allSubtasksDone,
      });
      if (outcome.xp > 0) {
        bus.emit({
          type: 'xp.gained',
          amount: outcome.xp,
          reason: task.parentTaskId === null ? 'task' : 'subtask',
          sourceId: id,
          taskId: id,
          totalXp: outcome.totalXp,
          logicalDate,
        });
      }
      if (outcome.levelUp) {
        bus.emit({
          type: 'level.up',
          from: outcome.levelUp.from,
          to: outcome.levelUp.to,
          totalXp: outcome.totalXp,
          cosmeticIds: cosmeticsUnlockedByLevels(outcome.levelUp.from, outcome.levelUp.to).map(
            (cosmetic) => cosmetic.id,
          ),
        });
      }
      announceSkillAward(bus, outcome.skillAward, {
        reason: task.parentTaskId === null ? 'task' : 'subtask',
        sourceId: id,
      });
    }
    const { allSubtasksDone: _done, spawnedId: _spawned, skillAward: _skills, ...result } = outcome;
    return result;
  }

  async function completeTask(id: string, options: ActionOptions = {}): Promise<CompleteResult> {
    const before = await repos.inTx((r) => requireTask(r, id));
    const result = await completeInternal(id);
    if (result.changed && options.record !== false) {
      undo.push({
        kind: 'task_completed',
        params: { title: before.title },
        undo: async () => {
          await uncompleteInternal(id, before.status === 'in_progress' ? 'in_progress' : 'todo');
        },
        redo: async () => {
          await completeInternal(id);
        },
      });
    }
    return result;
  }

  async function uncompleteInternal(
    id: string,
    restoreStatus: SettableStatus,
  ): Promise<UncompleteResult> {
    const outcome = await repos.inTx(
      async (r): Promise<UncompleteResult & { removedIds: string[] }> => {
        const task = await requireTask(r, id);
        if (task.status !== 'done') {
          return {
            changed: false,
            task,
            xpReverted: 0,
            totalXp: await r.xp.totalProfileXp(),
            removedIds: [],
          };
        }
        await r.tasks.update(id, { status: restoreStatus, completedAt: null, completedDate: null });
        const xpReverted = await r.xp.revertBySource('task', id);
        // Re-opening an `after_completion` instance withdraws the follow-up it created.
        const removedIds = task.completedAt
          ? await retractNextInstance(r, task, task.completedAt)
          : [];
        return {
          changed: true,
          task: await requireTask(r, id),
          xpReverted,
          totalXp: await r.xp.totalProfileXp(),
          removedIds,
        };
      },
    );
    if (outcome.changed) {
      for (const removed of outcome.removedIds) bus.emit({ type: 'task.deleted', taskId: removed });
      bus.emit({ type: 'task.uncompleted', taskId: id, xpReverted: outcome.xpReverted });
      if (outcome.xpReverted !== 0) {
        bus.emit({
          type: 'xp.reverted',
          amount: outcome.xpReverted,
          sourceId: id,
          totalXp: outcome.totalXp,
        });
      }
    }
    const { removedIds: _removed, ...result } = outcome;
    return result;
  }

  async function uncompleteTask(
    id: string,
    options: ActionOptions & { restoreStatus?: SettableStatus } = {},
  ): Promise<UncompleteResult> {
    const result = await uncompleteInternal(id, options.restoreStatus ?? 'todo');
    if (result.changed && options.record !== false) {
      undo.push({
        kind: 'task_uncompleted',
        params: { title: result.task.title },
        undo: async () => {
          await completeInternal(id);
        },
        redo: async () => {
          await uncompleteInternal(id, options.restoreStatus ?? 'todo');
        },
      });
    }
    return result;
  }

  /** Checkbox behaviour: open → done, done → open, cancelled → reopened. */
  async function toggleTask(id: string): Promise<CompleteResult | UncompleteResult | Task> {
    const task = await repos.inTx((r) => requireTask(r, id));
    if (task.status === 'done') return uncompleteTask(id);
    if (task.status === 'cancelled') return setStatus(id, 'todo');
    return completeTask(id);
  }

  async function setStatus(
    id: string,
    status: SettableStatus,
    options: ActionOptions = {},
  ): Promise<Task> {
    const current = await repos.inTx((r) => requireTask(r, id));
    if (current.status === 'done') {
      await uncompleteTask(id, { ...options, restoreStatus: status });
      return repos.inTx((r) => requireTask(r, id));
    }
    if (current.status === status) return current;
    await writeChanges(id, { status });
    if (options.record !== false) {
      undo.push({
        kind: 'task_status',
        params: { title: current.title },
        undo: () => writeChanges(id, { status: current.status }),
        redo: () => writeChanges(id, { status }),
      });
    }
    return repos.inTx((r) => requireTask(r, id));
  }

  // ---- Delete / restore -------------------------------------------------------------------------

  async function deleteTask(id: string, options: ActionOptions = {}): Promise<void> {
    const task = await repos.inTx(async (r) => {
      const found = await r.tasks.get(id);
      if (found?.deletedAt !== null) return undefined;
      await r.tasks.softDelete(id);
      return found;
    });
    if (!task) return;
    bus.emit({ type: 'task.deleted', taskId: id });
    if (options.record !== false) {
      undo.push({
        kind: 'task_deleted',
        params: { title: task.title },
        undo: () => restoreTask(id, { record: false }),
        redo: () => deleteTask(id, { record: false }),
      });
    }
  }

  async function restoreTask(id: string, options: ActionOptions = {}): Promise<void> {
    const task = await repos.inTx(async (r) => {
      const found = await r.tasks.get(id);
      if (found === undefined || found.deletedAt === null) return undefined;
      await r.tasks.restore(id);
      return found;
    });
    if (!task) return;
    bus.emit({ type: 'task.restored', taskId: id });
    if (options.record !== false) {
      undo.push({
        kind: 'task_restored',
        params: { title: task.title },
        undo: () => deleteTask(id, { record: false }),
        redo: () => restoreTask(id, { record: false }),
      });
    }
  }

  // ---- Order & hierarchy --------------------------------------------------------------------------

  async function applySortOrders(
    orders: readonly { id: string; sortOrder: number }[],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      for (const order of orders) await r.tasks.update(order.id, { sortOrder: order.sortOrder });
    });
    bus.emit({ type: 'tasks.reordered', taskIds: orders.map((order) => order.id) });
  }

  /** Moves `movedId` to `targetIndex` within `items` (the list as currently displayed). */
  async function reorderTask(
    items: readonly OrderedItem[],
    movedId: string,
    targetIndex: number,
    options: ActionOptions = {},
  ): Promise<void> {
    const updates = computeReorder(items, movedId, targetIndex);
    if (updates.length === 0) return;
    const previous = updates.map((update) => ({
      id: update.id,
      sortOrder: items.find((item) => item.id === update.id)?.sortOrder ?? update.sortOrder,
    }));
    await applySortOrders(updates);
    if (options.record !== false) {
      const title = (await repos.inTx((r) => r.tasks.get(movedId)))?.title ?? '';
      undo.push({
        kind: 'task_moved',
        params: { title },
        undo: () => applySortOrders(previous),
        redo: () => applySortOrders(updates),
      });
    }
  }

  /**
   * Makes `id` a subtask of `parentId`, or a top-level task again when `parentId` is `null`.
   * Subtasks are one level deep: the parent must be top-level and the task must have no
   * subtasks of its own.
   */
  async function setParent(
    id: string,
    parentId: string | null,
    options: ActionOptions = {},
  ): Promise<void> {
    const change = await repos.inTx(async (r) => {
      const task = await requireTask(r, id);
      if (task.parentTaskId === parentId) return undefined;
      let sortOrder: number;
      if (parentId === null) {
        const parent = task.parentTaskId ? await r.tasks.get(task.parentTaskId) : undefined;
        const anchor = parent?.sortOrder ?? orderAfter(await r.tasks.maxSortOrder()) - 1;
        const next = await r.tasks.nextTopLevelSortOrderAfter(anchor);
        sortOrder = next === null ? anchor + 1 : (anchor + next) / 2;
      } else {
        if (parentId === id)
          throw new TaskError('invalid_parent', 'A task cannot be its own subtask');
        const parent = await requireTask(r, parentId);
        if (parent.parentTaskId !== null)
          throw new TaskError('invalid_parent', 'Subtasks cannot have subtasks');
        if ((await r.tasks.listChildren(id)).length > 0) {
          throw new TaskError('invalid_parent', 'A task with subtasks cannot become a subtask');
        }
        const siblings = await r.tasks.listChildren(parentId);
        sortOrder = orderAfter(siblings.reduce((max, s) => Math.max(max, s.sortOrder), 0));
      }
      await r.tasks.update(id, { parentTaskId: parentId, sortOrder });
      return {
        title: task.title,
        previous: { parentTaskId: task.parentTaskId, sortOrder: task.sortOrder },
        next: { parentTaskId: parentId, sortOrder },
      };
    });
    if (!change) return;
    bus.emit({ type: 'task.updated', taskId: id });
    if (options.record !== false) {
      undo.push({
        kind: 'task_moved',
        params: { title: change.title },
        undo: () => writeChanges(id, change.previous),
        redo: () => writeChanges(id, change.next),
      });
    }
  }

  return {
    todayOf,
    createTask,
    updateTask,
    completeTask,
    uncompleteTask,
    toggleTask,
    setStatus,
    deleteTask,
    restoreTask,
    reorderTask,
    setParent,
  };
}

export type TaskService = ReturnType<typeof createTaskService>;
