/**
 * The task service bound to the real app: the live database, the system clock, the settings
 * store, the shared bus and the shared undo stack. Components call `taskActions` (every call is
 * error-safe: failures become a toast) and never touch repositories.
 */
import { getRepos } from '@/db/instance';
import type { QuickAddResult } from '@/domain/parse/quickAdd';
import type { SkillLinkInput } from '@/domain/skills/types';
import type { OrderedItem } from '@/domain/tasks/ordering';
import type { RecurrenceInput } from '@/domain/recurrence';
import type { NewTaskInput, Task, TaskPatch } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { undoStack } from '@/services/undoStack';
import { useSettingsStore } from '../settings/store';
import { reportActionError } from './errors';
import { createRecurrenceService, type RecurrenceService } from './recurrenceService';
import { createTaskService, type SettableStatus, type TaskService } from './service';

let service: TaskService | undefined;

export function getTaskService(): TaskService {
  service ??= createTaskService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
    undo: undoStack,
  });
  return service;
}

let recurrence: RecurrenceService | undefined;

export function getRecurrenceService(): RecurrenceService {
  recurrence ??= createRecurrenceService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
    undo: undoStack,
  });
  return recurrence;
}

/** Test seam. */
export function resetTaskService(): void {
  service = undefined;
  recurrence = undefined;
}

export interface QuickAddOptions {
  /** Date used when the text has none (`null` = leave the task undated). */
  defaultDate: LogicalDate | null;
  /** The goal (and milestone) the task is linked to: from `@goal`, or the goal page's bar. */
  goalId?: string | null;
  milestoneId?: string | null;
  /** Skills the task feeds: from `^skill`, or the skill page's "create a task". */
  skills?: readonly SkillLinkInput[];
}

/**
 * Creates a task from parsed quick-add text. A time without a date means "today"; a duration
 * becomes both the calendar block length and the time estimate.
 */
export function createFromQuickAdd(
  parsed: QuickAddResult,
  options: QuickAddOptions,
  today: LogicalDate,
): Promise<Task> {
  const scheduledDate =
    parsed.scheduledDate ?? (parsed.scheduledTime ? today : options.defaultDate);
  return getTaskService().createTask({
    title: parsed.title,
    scheduledDate,
    scheduledTime: parsed.scheduledTime,
    durationMinutes: parsed.durationMinutes,
    estimateMinutes: parsed.durationMinutes,
    dueDate: parsed.dueDate,
    difficulty: parsed.difficulty ?? undefined,
    priority: parsed.priority ?? undefined,
    tags: parsed.tags,
    goalId: options.goalId ?? undefined,
    milestoneId: options.milestoneId ?? undefined,
    skills: options.skills && options.skills.length > 0 ? [...options.skills] : undefined,
  });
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

/** Recurring series: make a task repeat, change the rule or the future instances, stop it. */
export const recurrenceActions = {
  make: (taskId: string, rule: RecurrenceInput) =>
    safely(() => getRecurrenceService().makeRecurring(taskId, rule)),
  update: (taskId: string, change: Parameters<RecurrenceService['updateSeries']>[1]) =>
    safely(() => getRecurrenceService().updateSeries(taskId, change)),
  stop: (taskId: string) => safely(() => getRecurrenceService().stopSeries(taskId)),
};

export const taskActions = {
  create: (input: NewTaskInput) => safely(() => getTaskService().createTask(input)),
  createFromQuickAdd: (parsed: QuickAddResult, options: QuickAddOptions, today: LogicalDate) =>
    safely(() => createFromQuickAdd(parsed, options, today)),
  update: (id: string, patch: TaskPatch) => safely(() => getTaskService().updateTask(id, patch)),
  toggle: (id: string) => safely(() => getTaskService().toggleTask(id)),
  complete: (id: string) => safely(() => getTaskService().completeTask(id)),
  uncomplete: (id: string) => safely(() => getTaskService().uncompleteTask(id)),
  setStatus: (id: string, status: SettableStatus) =>
    safely(() => getTaskService().setStatus(id, status)),
  remove: (id: string) => safely(() => getTaskService().deleteTask(id)),
  reorder: (items: readonly OrderedItem[], movedId: string, targetIndex: number) =>
    safely(() => getTaskService().reorderTask(items, movedId, targetIndex)),
  setParent: (id: string, parentId: string | null) =>
    safely(() => getTaskService().setParent(id, parentId)),
  addSubtask: (parentId: string, title: string) =>
    safely(() => getTaskService().createTask({ title, parentTaskId: parentId })),
  undo: () => safely(() => undoStack.undo()),
  redo: () => safely(() => undoStack.redo()),
};
