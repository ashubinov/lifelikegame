/**
 * The goal and area services bound to the real app: the live database, the system clock, the
 * settings store, the shared bus and the shared undo stack. Components call `goalActions` /
 * `areaActions` (every call is error-safe: failures become a toast) and never touch repositories.
 */
import { getRepos } from '@/db/instance';
import type {
  AreaPatch,
  GoalPatch,
  MetricLogInput,
  MilestonePatch,
  NewAreaInput,
  NewGoalInput,
  NewMilestoneInput,
} from '@/domain/goals/types';
import type { OrderedItem } from '@/domain/tasks/ordering';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { undoStack } from '@/services/undoStack';
import { useSettingsStore } from '../settings/store';
import { reportActionError } from '../tasks/errors';
import { createAreaService, type AreaService } from './areaService';
import { createGoalService, type GoalService, type SettableGoalStatus } from './service';

let goalService: GoalService | undefined;
let areaService: AreaService | undefined;

export function getGoalService(): GoalService {
  goalService ??= createGoalService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
    undo: undoStack,
  });
  return goalService;
}

export function getAreaService(): AreaService {
  areaService ??= createAreaService({ repos: getRepos(), bus, undo: undoStack });
  return areaService;
}

/** Test seam. */
export function resetGoalServices(): void {
  goalService = undefined;
  areaService = undefined;
}

/** Runs an action; on failure shows a toast and resolves `undefined` instead of throwing. */
async function safely<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    reportActionError(error);
    return undefined;
  }
}

export const goalActions = {
  create: (input: NewGoalInput) => safely(() => getGoalService().createGoal(input)),
  update: (id: string, patch: GoalPatch) => safely(() => getGoalService().updateGoal(id, patch)),
  complete: (id: string) => safely(() => getGoalService().completeGoal(id)),
  reopen: (id: string) => safely(() => getGoalService().reopenGoal(id)),
  setStatus: (id: string, status: SettableGoalStatus) =>
    safely(() => getGoalService().setStatus(id, status)),
  remove: (id: string) => safely(() => getGoalService().deleteGoal(id)),
  reorder: (items: readonly OrderedItem[], movedId: string, targetIndex: number) =>
    safely(() => getGoalService().reorderGoal(items, movedId, targetIndex)),
  saveRetrospective: (id: string, text: string, heading: string) =>
    safely(() => getGoalService().saveRetrospective(id, text, heading)),
  logMetric: (id: string, input: MetricLogInput) =>
    safely(() => getGoalService().logMetric(id, input)),
  removeMetricLog: (goalId: string, logId: string) =>
    safely(() => getGoalService().removeMetricLog(goalId, logId)),
  readyToComplete: (goalId: string) => safely(() => getGoalService().readyToComplete(goalId)),

  createMilestone: (goalId: string, input: NewMilestoneInput) =>
    safely(() => getGoalService().createMilestone(goalId, input)),
  updateMilestone: (id: string, patch: MilestonePatch) =>
    safely(() => getGoalService().updateMilestone(id, patch)),
  toggleMilestone: (id: string) => safely(() => getGoalService().toggleMilestone(id)),
  removeMilestone: (id: string) => safely(() => getGoalService().deleteMilestone(id)),
  reorderMilestone: (
    goalId: string,
    items: readonly OrderedItem[],
    movedId: string,
    targetIndex: number,
  ) => safely(() => getGoalService().reorderMilestone(goalId, items, movedId, targetIndex)),
};

export const areaActions = {
  create: (input: NewAreaInput) => safely(() => getAreaService().createArea(input)),
  update: (id: string, patch: AreaPatch) => safely(() => getAreaService().updateArea(id, patch)),
  remove: (id: string) => safely(() => getAreaService().deleteArea(id)),
  reorder: (items: readonly OrderedItem[], movedId: string, targetIndex: number) =>
    safely(() => getAreaService().reorderArea(items, movedId, targetIndex)),
};
