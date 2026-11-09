/**
 * The read model of a habit for the screens: its logs together with everything derived from them
 * (streak, 30-day rate, this week's progress, whether it is due today).
 */
import type { LogicalDate, WeekStart } from '../time';
import { addDays } from '../time';
import { isScheduledOn, weekProgress, type WeekProgress } from './schedule';
import { completionRate, type CompletionRate } from './stats';
import { computeHabitStreak, type HabitStreak } from './streak';
import type { Habit, HabitLog } from './types';

export interface HabitView {
  habit: Habit;
  logs: ReadonlyMap<LogicalDate, HabitLog>;
  streak: HabitStreak;
  /** Completion over the last 30 days. */
  rate30: CompletionRate;
  /** "2/3 this week" for `times_per_week` habits. */
  week: WeekProgress | null;
  todayLog: HabitLog | undefined;
  /** Should it appear on today's checklist? */
  dueToday: boolean;
  /** The habit counts for today (done, or a partial that keeps the streak). */
  doneToday: boolean;
}

export interface ViewOptions {
  today: LogicalDate;
  weekStart: WeekStart;
  partialKeepsStreak: boolean;
}

export const RATE_WINDOW_DAYS = 30;

export function buildHabitView(
  habit: Habit,
  logs: ReadonlyMap<LogicalDate, HabitLog>,
  options: ViewOptions,
): HabitView {
  const { today, weekStart, partialKeepsStreak } = options;
  const todayLog = logs.get(today);
  const week = weekProgress(habit, logs, today, weekStart, partialKeepsStreak);
  const scheduled = isScheduledOn(habit, today);
  // A weekly target stays on the checklist until the week is covered (and while today's log can
  // still be changed).
  const dueToday =
    habit.archivedAt === null &&
    scheduled &&
    (week === null || !week.met || todayLog !== undefined);

  return {
    habit,
    logs,
    streak: computeHabitStreak(habit, logs, { today, weekStart, partialKeepsStreak }),
    rate30: completionRate(habit, logs, addDays(today, -(RATE_WINDOW_DAYS - 1)), today, {
      today,
      weekStart,
      partialKeepsStreak,
    }),
    week,
    todayLog,
    dueToday,
    doneToday:
      todayLog !== undefined &&
      (todayLog.status === 'done' ||
        (todayLog.status === 'partial' &&
          partialKeepsStreak &&
          todayLog.value >= habit.targetValue / 2)),
  };
}

/** Habits still to do today (the sidebar badge and the Today header). */
export function remainingHabitsToday(views: readonly HabitView[]): number {
  return views.filter(
    (view) => view.dueToday && !view.doneToday && view.todayLog?.status !== 'skipped',
  ).length;
}
