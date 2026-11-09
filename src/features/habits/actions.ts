/**
 * The habit service bound to the real app: the live database, the system clock, the settings
 * store, the shared bus and the shared undo stack. Components call `habitActions` (every call is
 * error-safe: failures become a toast) and never touch repositories.
 */
import { getRepos } from '@/db/instance';
import type { HabitPatch, NewHabitInput } from '@/domain/habits/types';
import type { OrderedItem } from '@/domain/tasks/ordering';
import type { LogicalDate } from '@/domain/time';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { undoStack } from '@/services/undoStack';
import { useSettingsStore } from '../settings/store';
import { reportActionError } from '../tasks/errors';
import { createHabitService, type HabitService, type LogRequest } from './service';

let service: HabitService | undefined;

export function getHabitService(): HabitService {
  service ??= createHabitService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
    undo: undoStack,
  });
  return service;
}

/** Test seam. */
export function resetHabitService(): void {
  service = undefined;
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

export const habitActions = {
  create: (input: NewHabitInput) => safely(() => getHabitService().createHabit(input)),
  update: (id: string, patch: HabitPatch) => safely(() => getHabitService().updateHabit(id, patch)),
  archive: (id: string) => safely(() => getHabitService().archiveHabit(id)),
  unarchive: (id: string) => safely(() => getHabitService().unarchiveHabit(id)),
  remove: (id: string) => safely(() => getHabitService().deleteHabit(id)),
  reorder: (items: readonly OrderedItem[], movedId: string, targetIndex: number) =>
    safely(() => getHabitService().reorderHabit(items, movedId, targetIndex)),
  log: (id: string, date: LogicalDate, request?: LogRequest) =>
    safely(() => getHabitService().logHabit(id, date, request)),
  clear: (id: string, date: LogicalDate) => safely(() => getHabitService().clearLog(id, date)),
  toggle: (id: string, date: LogicalDate) => safely(() => getHabitService().toggleHabit(id, date)),
  add: (id: string, date: LogicalDate, delta: number) =>
    safely(() => getHabitService().addToHabit(id, date, delta)),
  setNote: (id: string, date: LogicalDate, note: string | null) =>
    safely(() => getHabitService().setLogNote(id, date, note)),
};
