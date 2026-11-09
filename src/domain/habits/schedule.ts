/**
 * When is a habit due? (docs/features/habits.md "Logic")
 *
 * `times_per_week` habits are due *every* day (any day may carry one of the week's n logs); the
 * week target is tracked separately in `weekProgress`.
 */
import {
  addDays,
  diffDays,
  endOfWeek,
  isoWeekday,
  startOfWeek,
  type LogicalDate,
  type WeekStart,
} from '../time';
import { countsAsDone } from './logs';
import type { HabitCore, HabitSchedule, LogMap } from './types';

type Scheduled = Pick<HabitCore, 'schedule' | 'startDate'>;

function matches(schedule: HabitSchedule, date: LogicalDate): boolean {
  switch (schedule.type) {
    case 'daily':
    case 'times_per_week':
      return true;
    case 'weekdays':
      return schedule.days.includes(isoWeekday(date));
    case 'every_n_days': {
      const delta = diffDays(schedule.anchor_date, date);
      return ((delta % schedule.n) + schedule.n) % schedule.n === 0;
    }
  }
}

/** Is `date` a day on which the habit is expected (never before its start date)? */
export function isScheduledOn(habit: Scheduled, date: LogicalDate): boolean {
  return date >= habit.startDate && matches(habit.schedule, date);
}

/** Every due date in `[from, to]`, oldest first. */
export function occurrencesBetween(
  habit: Scheduled,
  from: LogicalDate,
  to: LogicalDate,
): LogicalDate[] {
  const first = from > habit.startDate ? from : habit.startDate;
  const result: LogicalDate[] = [];
  for (let date = first; date <= to; date = addDays(date, 1)) {
    if (matches(habit.schedule, date)) result.push(date);
  }
  return result;
}

export interface WeekProgress {
  /** Days of the week with a log that counts. */
  done: number;
  /** Logs needed this week (`n`, less for a habit that started mid-week). */
  target: number;
  weekStart: LogicalDate;
  weekEnd: LogicalDate;
  /** The target is reached, or a freeze covers the week. */
  met: boolean;
}

/**
 * "2/3 this week" for `times_per_week` habits; `null` for every other schedule. Only logs up to
 * `through` (default: the end of the week) are counted, so a past moment can be reconstructed.
 */
export function weekProgress(
  habit: HabitCore,
  logs: LogMap,
  date: LogicalDate,
  weekStartDay: WeekStart,
  partialKeepsStreak: boolean,
  through?: LogicalDate,
): WeekProgress | null {
  if (habit.schedule.type !== 'times_per_week') return null;
  const weekStart = startOfWeek(date, weekStartDay);
  const weekEnd = endOfWeek(date, weekStartDay);
  const last = through !== undefined && through < weekEnd ? through : weekEnd;
  const available = Math.max(
    1,
    diffDays(habit.startDate > weekStart ? habit.startDate : weekStart, weekEnd) + 1,
  );
  const target = Math.min(habit.schedule.n, available);
  let done = 0;
  let frozen = false;
  for (let day = weekStart; day <= last; day = addDays(day, 1)) {
    const log = logs.get(day);
    if (!log) continue;
    if (log.status === 'frozen') frozen = true;
    else if (countsAsDone(log, habit.targetValue, partialKeepsStreak)) done += 1;
  }
  return { done, target, weekStart, weekEnd, met: frozen || done >= target };
}
