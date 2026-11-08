/**
 * End-of-day rollover (docs/features/today-and-tasks.md "Rollover", docs/01-architecture.md §6).
 *
 * Closing a logical day `D`:
 *  - `move_to_today`: every unfinished task planned for `D` or earlier moves to `D + 1` and its
 *    `rollover_count` grows by one. Closing several missed days one after another therefore
 *    carries a task forward once per day, which is exactly what `rollover_count` means.
 *  - `keep_overdue`: nothing moves; the tasks show up in "Просрочено".
 * A `day_closures` row records the day, so running the routine again changes nothing.
 */
import { addDays, type LogicalDate } from '../time';
import { isOpen, type Task } from './types';

export type RolloverMode = 'move_to_today' | 'keep_overdue';

export interface RolloverMove {
  taskId: string;
  from: LogicalDate;
  to: LogicalDate;
  rolloverCount: number;
}

/** Never close more than about a year of missed days at once (older days carry no new facts). */
export const MAX_CATCH_UP_DAYS = 400;

/**
 * Days that still have to be closed, oldest first: everything after `lastClosed` (or from
 * `firstDay` when nothing was ever closed) up to and including yesterday.
 */
export function closableDates(args: {
  lastClosed: LogicalDate | null;
  /** First day of the installation, used when no day has been closed yet. */
  firstDay: LogicalDate;
  today: LogicalDate;
  maxDays?: number;
}): LogicalDate[] {
  const { lastClosed, firstDay, today, maxDays = MAX_CATCH_UP_DAYS } = args;
  const yesterday = addDays(today, -1);
  let cursor = lastClosed === null ? firstDay : addDays(lastClosed, 1);
  const dates: LogicalDate[] = [];
  while (cursor <= yesterday) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates.length > maxDays ? dates.slice(dates.length - maxDays) : dates;
}

/** Whether a task is carried over when `closedDate` is closed. */
export function isRollable(task: Task, closedDate: LogicalDate): boolean {
  return (
    isOpen(task) &&
    task.deletedAt === null &&
    task.scheduledDate !== null &&
    task.scheduledDate <= closedDate &&
    // Recurring templates are not tasks the user works on; their instances roll instead.
    task.recurrence === null
  );
}

export function planRollover(
  tasks: readonly Task[],
  closedDate: LogicalDate,
  mode: RolloverMode,
): RolloverMove[] {
  if (mode === 'keep_overdue') return [];
  const to = addDays(closedDate, 1);
  return tasks.flatMap((task) =>
    isRollable(task, closedDate) && task.scheduledDate !== null
      ? [{ taskId: task.id, from: task.scheduledDate, to, rolloverCount: task.rolloverCount + 1 }]
      : [],
  );
}
