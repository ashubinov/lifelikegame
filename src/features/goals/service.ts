/**
 * Goal actions (docs/01-architecture.md §2): load state through repositories, let the pure domain
 * decide, persist everything in ONE transaction, then announce the result on the bus. Every action
 * that makes sense to take back records an undo entry.
 *
 * Built from injected dependencies so tests can drive it with a fake clock and an in-memory
 * database; `actions.ts` binds the real ones.
 */
import type { Repositories, TxRepositories } from '@/db/instance';
import type { TaskLink } from '@/db/repositories/goalsRepo';
import { goalCompletionXp, milestoneXp } from '@/domain/gamification/goals';
import {
  canComplete,
  goalPatchSchema,
  hasValidDates,
  metricLogSchema,
  milestonePatchSchema,
  newGoalSchema,
  newMilestoneSchema,
  type Goal,
  type GoalPatch,
  type GoalStatus,
  type MetricLog,
  type MetricLogInput,
  type Milestone,
  type MilestonePatch,
  type NewGoalInput,
  type NewMilestoneInput,
} from '@/domain/goals/types';
import { upsertRetrospective } from '@/domain/goals/retrospective';
import { canSetParent } from '@/domain/goals/tree';
import type { Settings } from '@/domain/settings/schema';
import { computeReorder, orderAfter, type OrderedItem } from '@/domain/tasks/ordering';
import { diffDays, getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import {
  announceAward,
  announceRevert,
  awardProfileXp,
  revertSourceXp,
} from '../gamification/award';
import { loadGoalsSnapshot } from './load';

export type GoalErrorCode =
  'not_found' | 'milestone_not_found' | 'area_not_found' | 'invalid_parent' | 'invalid_dates';

export class GoalError extends Error {
  constructor(
    readonly code: GoalErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'GoalError';
  }
}

export interface GoalServiceDeps {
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

/** Statuses a user can pick directly (completing goes through `completeGoal`). */
export type SettableGoalStatus = Exclude<GoalStatus, 'completed'>;

export interface CompleteGoalResult {
  /** `false` when the goal was not open (nothing happened). */
  changed: boolean;
  goal: Goal;
  xp: number;
  tasksDone: number;
  daysTaken: number;
  totalXp: number;
}

export interface ReopenGoalResult {
  changed: boolean;
  goal: Goal;
  xpReverted: number;
}

export interface CompleteMilestoneResult {
  changed: boolean;
  milestone: Milestone;
  xp: number;
  totalXp: number;
}

export interface ReopenMilestoneResult {
  changed: boolean;
  milestone: Milestone;
  xpReverted: number;
}

type GoalColumns = Parameters<TxRepositories['goals']['update']>[1];
type MilestoneColumns = Parameters<TxRepositories['goals']['updateMilestone']>[1];

/** What deleting a goal changed besides the goal itself, so undo can put it all back. */
interface GoalDeletion {
  goal: Goal;
  links: TaskLink[];
  childIds: string[];
}

export function createGoalService(deps: GoalServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, undo } = deps;

  const dayStartHour = (): number => getSettings()['general.day_start_hour'];
  const todayOf = (): LogicalDate => getLogicalDate(clock.now(), dayStartHour(), timeZone);
  const toLogicalDate = (iso: string): LogicalDate =>
    getLogicalDate(new Date(iso), dayStartHour(), timeZone);

  async function requireGoal(r: Pick<TxRepositories, 'goals'>, id: string): Promise<Goal> {
    const goal = await r.goals.get(id);
    if (goal?.deletedAt === null) return goal;
    throw new GoalError('not_found', `Goal ${id} not found`);
  }

  async function requireMilestone(
    r: Pick<TxRepositories, 'goals'>,
    id: string,
  ): Promise<Milestone> {
    const milestone = await r.goals.getMilestone(id);
    if (milestone?.deletedAt === null) return milestone;
    throw new GoalError('milestone_not_found', `Milestone ${id} not found`);
  }

  /** Checks the links a goal patch introduces (parent, area) inside the transaction. */
  async function checkLinks(
    r: TxRepositories,
    goalId: string | null,
    changes: { parentGoalId?: string | null; areaId?: string | null },
  ): Promise<void> {
    if (changes.parentGoalId) {
      const parent = await r.goals.get(changes.parentGoalId);
      if (parent?.deletedAt !== null) throw new GoalError('not_found', 'Parent goal not found');
      if (goalId !== null && !canSetParent(await r.goals.listLive(), goalId, parent.id)) {
        throw new GoalError('invalid_parent', 'A goal cannot sit under itself or its sub-goals');
      }
    }
    if (changes.areaId && (await r.areas.get(changes.areaId)) === undefined) {
      throw new GoalError('area_not_found', 'Area not found');
    }
  }

  // ---- Create ----------------------------------------------------------------------------

  async function createGoal(input: NewGoalInput, options: ActionOptions = {}): Promise<Goal> {
    const parsed = newGoalSchema.parse(input);
    if (!hasValidDates(parsed.startDate ?? null, parsed.targetDate ?? null)) {
      throw new GoalError('invalid_dates', 'The start date is after the target date');
    }

    const goal = await repos.inTx(async (r) => {
      await checkLinks(r, null, parsed);
      const id = await r.goals.insert({
        ...parsed,
        // A metric goal starts at its starting value.
        metricCurrent:
          parsed.metricCurrent ?? (parsed.progressMode === 'metric' ? parsed.metricStart : null),
        sortOrder: orderAfter(await r.goals.maxSortOrder()),
      });
      return requireGoal(r, id);
    });

    bus.emit({ type: 'goal.created', goalId: goal.id });
    if (options.record !== false) {
      undo.push({
        kind: 'goal_created',
        params: { title: goal.title },
        undo: async () => {
          await deleteInternal(goal.id);
        },
        redo: async () => {
          await restoreInternal(goal.id);
        },
      });
    }
    return goal;
  }

  // ---- Edit -----------------------------------------------------------------------------------

  async function writeChanges(id: string, columns: GoalColumns): Promise<void> {
    await repos.inTx(async (r) => {
      await requireGoal(r, id);
      await r.goals.update(id, columns);
    });
    bus.emit({ type: 'goal.updated', goalId: id });
  }

  async function updateGoal(
    id: string,
    patch: GoalPatch,
    options: ActionOptions = {},
  ): Promise<Goal> {
    const valid = goalPatchSchema.parse(patch);

    const { before, forward, inverse } = await repos.inTx(async (r) => {
      const current = await requireGoal(r, id);
      const forwardColumns: Record<string, unknown> = {};
      const inverseColumns: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(valid)) {
        // zod keeps keys the caller passed as `undefined`; those mean "leave unchanged".
        const value: unknown = rawValue;
        const previous = current[key as keyof Goal];
        if (value !== undefined && value !== previous) {
          forwardColumns[key] = value;
          inverseColumns[key] = previous;
        }
      }

      const nextStart = (
        'startDate' in forwardColumns ? forwardColumns.startDate : current.startDate
      ) as LogicalDate | null;
      const nextTarget = (
        'targetDate' in forwardColumns ? forwardColumns.targetDate : current.targetDate
      ) as LogicalDate | null;
      if (!hasValidDates(nextStart, nextTarget)) {
        throw new GoalError('invalid_dates', 'The start date is after the target date');
      }
      await checkLinks(r, id, {
        parentGoalId:
          'parentGoalId' in forwardColumns
            ? (forwardColumns.parentGoalId as string | null)
            : undefined,
        areaId: 'areaId' in forwardColumns ? (forwardColumns.areaId as string | null) : undefined,
      });

      if (Object.keys(forwardColumns).length > 0) await r.goals.update(id, forwardColumns);
      return { before: current, forward: forwardColumns, inverse: inverseColumns };
    });

    if (Object.keys(forward).length > 0) {
      bus.emit({ type: 'goal.updated', goalId: id });
      if (options.record !== false) {
        undo.push({
          kind: 'goal_edited',
          params: { title: before.title },
          undo: () => writeChanges(id, inverse),
          redo: () => writeChanges(id, forward),
        });
      }
    }
    return repos.inTx((r) => requireGoal(r, id));
  }

  /**
   * Saves the retrospective written after completing a goal into its description (see
   * `domain/goals/retrospective.ts`). Undoable like any other edit.
   */
  async function saveRetrospective(id: string, text: string, heading: string): Promise<Goal> {
    const goal = await repos.inTx((r) => requireGoal(r, id));
    const description = upsertRetrospective(goal.description, text, heading);
    if (description === goal.description) return goal;
    return updateGoal(id, { description });
  }

  // ---- Status ----------------------------------------------------------------------------------

  async function completeInternal(id: string): Promise<CompleteGoalResult> {
    const settings = getSettings();
    const now = clock.now();
    const logicalDate = todayOf();

    const outcome = await repos.inTx(async (r) => {
      const goal = await requireGoal(r, id);
      if (!canComplete(goal)) {
        return { changed: false as const, goal, award: null, tasksDone: 0, daysTaken: 0 };
      }
      await r.goals.update(id, { status: 'completed', completedAt: now.toISOString() });
      const award = await awardProfileXp(r, settings, {
        amount: goalCompletionXp(goal.size, settings['xp.goal_completion']),
        reason: 'goal',
        sourceType: 'goal',
        sourceId: id,
        logicalDate,
        meta: { size: goal.size },
      });
      const done = await r.goals.doneCountsByDate(id);
      const start = goal.startDate ?? toLogicalDate(goal.createdAt);
      return {
        changed: true as const,
        goal: await requireGoal(r, id),
        award,
        tasksDone: done.reduce((sum, entry) => sum + entry.amount, 0),
        daysTaken: Math.max(1, diffDays(start, logicalDate) + 1),
      };
    });

    if (!outcome.changed) {
      const totalXp = await repos.xp.totalProfileXp();
      return { changed: false, goal: outcome.goal, xp: 0, tasksDone: 0, daysTaken: 0, totalXp };
    }
    const { award } = outcome;
    bus.emit({
      type: 'goal.completed',
      goalId: id,
      xp: award.amount,
      tasksDone: outcome.tasksDone,
      daysTaken: outcome.daysTaken,
      logicalDate,
    });
    announceAward(bus, award, { reason: 'goal', sourceId: id, logicalDate });
    return {
      changed: true,
      goal: outcome.goal,
      xp: award.amount,
      tasksDone: outcome.tasksDone,
      daysTaken: outcome.daysTaken,
      totalXp: award.totalXp,
    };
  }

  /** Marks an active or paused goal done: XP, the "goal completed" event, an undo entry. */
  async function completeGoal(
    id: string,
    options: ActionOptions = {},
  ): Promise<CompleteGoalResult> {
    const before = await repos.inTx((r) => requireGoal(r, id));
    const result = await completeInternal(id);
    if (result.changed && options.record !== false) {
      undo.push({
        kind: 'goal_completed',
        params: { title: before.title },
        undo: async () => {
          await reopenInternal(id, before.status === 'paused' ? 'paused' : 'active');
        },
        redo: async () => {
          await completeInternal(id);
        },
      });
    }
    return result;
  }

  async function reopenInternal(id: string, status: SettableGoalStatus): Promise<ReopenGoalResult> {
    const outcome = await repos.inTx(async (r) => {
      const goal = await requireGoal(r, id);
      if (goal.status !== 'completed') {
        return { changed: false as const, goal, revert: null };
      }
      await r.goals.update(id, { status, completedAt: null });
      const revert = await revertSourceXp(r, 'goal', id);
      return { changed: true as const, goal: await requireGoal(r, id), revert };
    });
    if (!outcome.changed) return { changed: false, goal: outcome.goal, xpReverted: 0 };
    bus.emit({ type: 'goal.reopened', goalId: id, xpReverted: outcome.revert.xpReverted });
    announceRevert(bus, outcome.revert, id);
    return { changed: true, goal: outcome.goal, xpReverted: outcome.revert.xpReverted };
  }

  /** Takes a completed goal back to active (or paused), reverting its XP. */
  async function reopenGoal(
    id: string,
    options: ActionOptions & { status?: SettableGoalStatus } = {},
  ): Promise<ReopenGoalResult> {
    const status = options.status ?? 'active';
    const result = await reopenInternal(id, status);
    if (result.changed && options.record !== false) {
      undo.push({
        kind: 'goal_reopened',
        params: { title: result.goal.title },
        undo: async () => {
          await completeInternal(id);
        },
        redo: async () => {
          await reopenInternal(id, status);
        },
      });
    }
    return result;
  }

  /** Pause, resume, abandon or archive. Reopens a completed goal first (taking its XP back). */
  async function setStatus(
    id: string,
    status: SettableGoalStatus,
    options: ActionOptions = {},
  ): Promise<Goal> {
    const current = await repos.inTx((r) => requireGoal(r, id));
    if (current.status === 'completed') {
      await reopenGoal(id, { ...options, status });
      return repos.inTx((r) => requireGoal(r, id));
    }
    if (current.status === status) return current;
    await writeChanges(id, { status });
    if (options.record !== false) {
      undo.push({
        kind: 'goal_status',
        params: { title: current.title },
        undo: () => writeChanges(id, { status: current.status }),
        redo: () => writeChanges(id, { status }),
      });
    }
    return repos.inTx((r) => requireGoal(r, id));
  }

  // ---- Delete / restore ----------------------------------------------------------------------------

  /**
   * Soft-deletes the goal. Its sub-goals move up to its own parent and its tasks lose the link
   * (they stay as plain tasks); both are remembered so a restore puts everything back.
   */
  async function deleteInternal(id: string): Promise<GoalDeletion | undefined> {
    const deletion = await repos.inTx(async (r) => {
      const goal = await r.goals.get(id);
      if (goal?.deletedAt !== null) return undefined;
      const children = await r.goals.listChildren(id);
      for (const child of children)
        await r.goals.update(child.id, { parentGoalId: goal.parentGoalId });
      const links = await r.goals.linkedTasks(id);
      await r.goals.setTaskLinks(
        links.map((link) => ({ id: link.id, goalId: null, milestoneId: null })),
      );
      await r.goals.softDelete(id);
      return { goal, links, childIds: children.map((child) => child.id) };
    });
    if (deletion) bus.emit({ type: 'goal.deleted', goalId: id });
    return deletion;
  }

  async function restoreInternal(id: string, snapshot?: GoalDeletion): Promise<boolean> {
    const restored = await repos.inTx(async (r) => {
      const found = await r.goals.get(id);
      if (found === undefined || found.deletedAt === null) return false;
      await r.goals.restore(id);
      if (snapshot) {
        for (const childId of snapshot.childIds) {
          const child = await r.goals.get(childId);
          if (child?.deletedAt === null) await r.goals.update(childId, { parentGoalId: id });
        }
        await r.goals.setTaskLinks(snapshot.links);
      }
      return true;
    });
    if (restored) bus.emit({ type: 'goal.restored', goalId: id });
    return restored;
  }

  async function deleteGoal(id: string, options: ActionOptions = {}): Promise<void> {
    const first = await deleteInternal(id);
    if (!first) return;
    if (options.record !== false) {
      let snapshot = first;
      undo.push({
        kind: 'goal_deleted',
        params: { title: first.goal.title },
        undo: async () => {
          await restoreInternal(id, snapshot);
        },
        redo: async () => {
          snapshot = (await deleteInternal(id)) ?? snapshot;
        },
      });
    }
  }

  async function restoreGoal(id: string): Promise<void> {
    await restoreInternal(id);
  }

  // ---- Order ------------------------------------------------------------------------------------------

  async function applySortOrders(
    orders: readonly { id: string; sortOrder: number }[],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      for (const order of orders) await r.goals.update(order.id, { sortOrder: order.sortOrder });
    });
    bus.emit({ type: 'goals.reordered', goalIds: orders.map((order) => order.id) });
  }

  /** Moves `movedId` to `targetIndex` within `items` (the list as currently displayed). */
  async function reorderGoal(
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
      const title = (await repos.inTx((r) => r.goals.get(movedId)))?.title ?? '';
      undo.push({
        kind: 'goal_moved',
        params: { title },
        undo: () => applySortOrders(previous),
        redo: () => applySortOrders(updates),
      });
    }
  }

  // ---- Milestones ---------------------------------------------------------------------------------------

  async function createMilestone(
    goalId: string,
    input: NewMilestoneInput,
    options: ActionOptions = {},
  ): Promise<Milestone> {
    const parsed = newMilestoneSchema.parse(input);
    const milestone = await repos.inTx(async (r) => {
      await requireGoal(r, goalId);
      const id = await r.goals.insertMilestone({
        ...parsed,
        goalId,
        sortOrder: orderAfter(await r.goals.maxMilestoneSortOrder(goalId)),
      });
      return requireMilestone(r, id);
    });
    bus.emit({ type: 'milestone.created', goalId, milestoneId: milestone.id });
    if (options.record !== false) {
      undo.push({
        kind: 'milestone_created',
        params: { title: milestone.title },
        undo: () => deleteMilestoneInternal(milestone.id).then(() => undefined),
        redo: () => restoreMilestoneInternal(milestone.id).then(() => undefined),
      });
    }
    return milestone;
  }

  async function writeMilestoneChanges(id: string, columns: MilestoneColumns): Promise<void> {
    const milestone = await repos.inTx(async (r) => {
      const found = await requireMilestone(r, id);
      await r.goals.updateMilestone(id, columns);
      return found;
    });
    bus.emit({ type: 'milestone.updated', goalId: milestone.goalId, milestoneId: id });
  }

  async function updateMilestone(
    id: string,
    patch: MilestonePatch,
    options: ActionOptions = {},
  ): Promise<Milestone> {
    const valid = milestonePatchSchema.parse(patch);
    const { before, forward, inverse } = await repos.inTx(async (r) => {
      const current = await requireMilestone(r, id);
      const forwardColumns: Record<string, unknown> = {};
      const inverseColumns: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(valid)) {
        const value: unknown = rawValue;
        const previous = current[key as keyof Milestone];
        if (value !== undefined && value !== previous) {
          forwardColumns[key] = value;
          inverseColumns[key] = previous;
        }
      }
      if (Object.keys(forwardColumns).length > 0) await r.goals.updateMilestone(id, forwardColumns);
      return { before: current, forward: forwardColumns, inverse: inverseColumns };
    });
    if (Object.keys(forward).length > 0) {
      bus.emit({ type: 'milestone.updated', goalId: before.goalId, milestoneId: id });
      if (options.record !== false) {
        undo.push({
          kind: 'milestone_edited',
          params: { title: before.title },
          undo: () => writeMilestoneChanges(id, inverse),
          redo: () => writeMilestoneChanges(id, forward),
        });
      }
    }
    return repos.inTx((r) => requireMilestone(r, id));
  }

  async function completeMilestoneInternal(id: string): Promise<CompleteMilestoneResult> {
    const settings = getSettings();
    const now = clock.now();
    const logicalDate = todayOf();

    const outcome = await repos.inTx(async (r) => {
      const milestone = await requireMilestone(r, id);
      if (milestone.status === 'done') {
        return { changed: false as const, milestone, award: null, goalId: milestone.goalId };
      }
      const goal = await requireGoal(r, milestone.goalId);
      await r.goals.updateMilestone(id, { status: 'done', completedAt: now.toISOString() });
      const award = await awardProfileXp(r, settings, {
        amount: milestoneXp(goal.size, milestone.xpReward, settings['xp.milestone_base']),
        reason: 'milestone',
        sourceType: 'milestone',
        sourceId: id,
        logicalDate,
        meta: { goalId: goal.id, size: goal.size, overridden: milestone.xpReward !== null },
      });
      return {
        changed: true as const,
        milestone: await requireMilestone(r, id),
        award,
        goalId: goal.id,
      };
    });

    if (!outcome.changed) {
      return {
        changed: false,
        milestone: outcome.milestone,
        xp: 0,
        totalXp: await repos.xp.totalProfileXp(),
      };
    }
    const { award } = outcome;
    bus.emit({
      type: 'milestone.completed',
      goalId: outcome.goalId,
      milestoneId: id,
      xp: award.amount,
      logicalDate,
    });
    announceAward(bus, award, { reason: 'milestone', sourceId: id, logicalDate });
    return {
      changed: true,
      milestone: outcome.milestone,
      xp: award.amount,
      totalXp: award.totalXp,
    };
  }

  async function reopenMilestoneInternal(id: string): Promise<ReopenMilestoneResult> {
    const outcome = await repos.inTx(async (r) => {
      const milestone = await requireMilestone(r, id);
      if (milestone.status !== 'done') return { changed: false as const, milestone, revert: null };
      await r.goals.updateMilestone(id, { status: 'open', completedAt: null });
      const revert = await revertSourceXp(r, 'milestone', id);
      return { changed: true as const, milestone: await requireMilestone(r, id), revert };
    });
    if (!outcome.changed) return { changed: false, milestone: outcome.milestone, xpReverted: 0 };
    bus.emit({
      type: 'milestone.reopened',
      goalId: outcome.milestone.goalId,
      milestoneId: id,
      xpReverted: outcome.revert.xpReverted,
    });
    announceRevert(bus, outcome.revert, id);
    return { changed: true, milestone: outcome.milestone, xpReverted: outcome.revert.xpReverted };
  }

  async function completeMilestone(
    id: string,
    options: ActionOptions = {},
  ): Promise<CompleteMilestoneResult> {
    const result = await completeMilestoneInternal(id);
    if (result.changed && options.record !== false) {
      undo.push({
        kind: 'milestone_completed',
        params: { title: result.milestone.title },
        undo: async () => {
          await reopenMilestoneInternal(id);
        },
        redo: async () => {
          await completeMilestoneInternal(id);
        },
      });
    }
    return result;
  }

  async function reopenMilestone(
    id: string,
    options: ActionOptions = {},
  ): Promise<ReopenMilestoneResult> {
    const result = await reopenMilestoneInternal(id);
    if (result.changed && options.record !== false) {
      undo.push({
        kind: 'milestone_reopened',
        params: { title: result.milestone.title },
        undo: async () => {
          await completeMilestoneInternal(id);
        },
        redo: async () => {
          await reopenMilestoneInternal(id);
        },
      });
    }
    return result;
  }

  /** Checkbox behaviour: open → done, done → open. */
  async function toggleMilestone(
    id: string,
  ): Promise<CompleteMilestoneResult | ReopenMilestoneResult> {
    const milestone = await repos.inTx((r) => requireMilestone(r, id));
    return milestone.status === 'done' ? reopenMilestone(id) : completeMilestone(id);
  }

  async function deleteMilestoneInternal(
    id: string,
  ): Promise<{ milestone: Milestone; links: TaskLink[] } | undefined> {
    const deletion = await repos.inTx(async (r) => {
      const milestone = await r.goals.getMilestone(id);
      if (milestone?.deletedAt !== null) return undefined;
      const links = await r.goals.milestoneTasks(id);
      // Tasks keep their goal; only the milestone link goes.
      await r.goals.setTaskLinks(links.map((link) => ({ ...link, milestoneId: null })));
      await r.goals.softDeleteMilestone(id);
      return { milestone, links };
    });
    if (deletion) {
      bus.emit({ type: 'milestone.deleted', goalId: deletion.milestone.goalId, milestoneId: id });
    }
    return deletion;
  }

  async function restoreMilestoneInternal(
    id: string,
    links: readonly TaskLink[] = [],
  ): Promise<boolean> {
    const goalId = await repos.inTx(async (r) => {
      const found = await r.goals.getMilestone(id);
      if (found === undefined || found.deletedAt === null) return undefined;
      await r.goals.restoreMilestone(id);
      await r.goals.setTaskLinks(links);
      return found.goalId;
    });
    if (goalId === undefined) return false;
    bus.emit({ type: 'milestone.restored', goalId, milestoneId: id });
    return true;
  }

  async function deleteMilestone(id: string, options: ActionOptions = {}): Promise<void> {
    const first = await deleteMilestoneInternal(id);
    if (!first) return;
    if (options.record !== false) {
      let links = first.links;
      undo.push({
        kind: 'milestone_deleted',
        params: { title: first.milestone.title },
        undo: async () => {
          await restoreMilestoneInternal(id, links);
        },
        redo: async () => {
          links = (await deleteMilestoneInternal(id))?.links ?? links;
        },
      });
    }
  }

  async function applyMilestoneOrders(
    goalId: string,
    orders: readonly { id: string; sortOrder: number }[],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      for (const order of orders)
        await r.goals.updateMilestone(order.id, { sortOrder: order.sortOrder });
    });
    bus.emit({ type: 'milestones.reordered', goalId });
  }

  async function reorderMilestone(
    goalId: string,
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
    await applyMilestoneOrders(goalId, updates);
    if (options.record !== false) {
      const title = (await repos.inTx((r) => r.goals.getMilestone(movedId)))?.title ?? '';
      undo.push({
        kind: 'milestone_moved',
        params: { title },
        undo: () => applyMilestoneOrders(goalId, previous),
        redo: () => applyMilestoneOrders(goalId, updates),
      });
    }
  }

  // ---- Metric ----------------------------------------------------------------------------------------------

  async function writeMetric(
    goalId: string,
    current: number | null,
    log: { id: string; value: number; note: string | null } | { removeId: string } | null,
  ): Promise<void> {
    await repos.inTx(async (r) => {
      await requireGoal(r, goalId);
      if (log && 'id' in log) await r.goals.insertMetricLog(goalId, log.value, log.note, log.id);
      if (log && 'removeId' in log) await r.goals.deleteMetricLog(log.removeId);
      await r.goals.update(goalId, { metricCurrent: current });
    });
    bus.emit({ type: 'goal.updated', goalId });
  }

  /** Records a new value of a metric goal and makes it the goal's current value. */
  async function logMetric(
    goalId: string,
    input: MetricLogInput,
    options: ActionOptions = {},
  ): Promise<MetricLog> {
    const valid = metricLogSchema.parse(input);
    const { goal, log } = await repos.inTx(async (r) => {
      const found = await requireGoal(r, goalId);
      const id = await r.goals.insertMetricLog(goalId, valid.value, valid.note ?? null);
      await r.goals.update(goalId, { metricCurrent: valid.value });
      const created = await r.goals.getMetricLog(id);
      if (!created) throw new GoalError('not_found', 'The metric log disappeared');
      return { goal: found, log: created };
    });
    bus.emit({ type: 'goal.metric_logged', goalId, value: valid.value });
    if (options.record !== false) {
      const previous = goal.metricCurrent;
      undo.push({
        kind: 'metric_logged',
        params: { title: goal.title },
        undo: () => writeMetric(goalId, previous, { removeId: log.id }),
        redo: () =>
          writeMetric(goalId, log.value, { id: log.id, value: log.value, note: log.note }),
      });
    }
    return log;
  }

  /**
   * Deletes one logged value. When it was the latest, the goal's current value falls back to the
   * newest remaining one (or to the starting value).
   */
  async function removeMetricLog(goalId: string, logId: string): Promise<void> {
    await repos.inTx(async (r) => {
      const goal = await requireGoal(r, goalId);
      const log = await r.goals.getMetricLog(logId);
      if (log?.goalId !== goalId) return;
      const latest = await r.goals.latestMetricValue(goalId);
      await r.goals.deleteMetricLog(logId);
      if (latest === log.value) {
        const next = await r.goals.latestMetricValue(goalId);
        await r.goals.update(goalId, { metricCurrent: next ?? goal.metricStart });
      }
    });
    bus.emit({ type: 'goal.updated', goalId });
  }

  // ---- Suggestions ------------------------------------------------------------------------------------------

  /**
   * The goal (if any) that has just reached 100% and is still open — the UI offers to complete it.
   * `goalId` is the goal a finished task or milestone belongs to; its ancestors are checked too,
   * because a parent that averages its sub-goals may have reached 100% as well.
   */
  async function readyToComplete(goalId: string): Promise<Goal | null> {
    const snapshot = await loadGoalsSnapshot(repos, {
      settings: getSettings(),
      today: todayOf(),
      timeZone,
    });
    let id: string | null = goalId;
    for (let depth = 0; id !== null && depth < 20; depth += 1) {
      const view = snapshot.views.get(id);
      if (!view) return null;
      if (view.readyToComplete) return view.goal;
      id = view.goal.parentGoalId;
    }
    return null;
  }

  return {
    todayOf,
    createGoal,
    updateGoal,
    saveRetrospective,
    completeGoal,
    reopenGoal,
    setStatus,
    deleteGoal,
    restoreGoal,
    reorderGoal,
    createMilestone,
    updateMilestone,
    completeMilestone,
    reopenMilestone,
    toggleMilestone,
    deleteMilestone,
    reorderMilestone,
    logMetric,
    removeMetricLog,
    readyToComplete,
  };
}

export type GoalService = ReturnType<typeof createGoalService>;
