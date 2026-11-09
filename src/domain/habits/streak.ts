/**
 * Habit streaks (docs/04-gamification.md §4.2).
 *
 *  - `daily` / `weekdays` / `every_n_days`: consecutive *scheduled* occurrences that count (done or
 *    frozen; a partial only with `habits.partial_keeps_streak`). Days without an occurrence neither
 *    break nor extend the streak; a skipped day is neutral.
 *  - `times_per_week`: counted in **weeks** in which the target was met (or a freeze covered it).
 *
 * The current day (the current week for weekly targets) can never break a streak until it is over.
 */
import { addDays, endOfWeek, startOfWeek, type LogicalDate, type WeekStart } from '../time';
import { streakEffect } from './logs';
import { isScheduledOn, occurrencesBetween, weekProgress } from './schedule';
import type { HabitCore, LogMap } from './types';

export interface StreakOptions {
  today: LogicalDate;
  weekStart: WeekStart;
  partialKeepsStreak: boolean;
  /**
   * The current day is still open and cannot break the streak yet (default `true`). Pass `false`
   * to evaluate a day that has already been closed.
   */
  pendingToday?: boolean;
}

export interface HabitStreak {
  /** Run length counting back from today (days, or weeks for weekly targets). */
  current: number;
  best: number;
  unit: 'days' | 'weeks';
  /** The last occurrence (or week start) in the current run. */
  lastCounted: LogicalDate | null;
}

export function computeHabitStreak(
  habit: HabitCore,
  logs: LogMap,
  options: StreakOptions,
): HabitStreak {
  const { today, weekStart, partialKeepsStreak } = options;
  const pending = options.pendingToday ?? true;
  const unit = habit.schedule.type === 'times_per_week' ? 'weeks' : 'days';
  let run = 0;
  let best = 0;
  let lastCounted: LogicalDate | null = null;
  if (habit.startDate > today) return { current: 0, best: 0, unit, lastCounted: null };

  if (habit.schedule.type === 'times_per_week') {
    const currentWeek = startOfWeek(today, weekStart);
    const weekOver = today >= endOfWeek(today, weekStart);
    for (
      let week = startOfWeek(habit.startDate, weekStart);
      week <= currentWeek;
      week = addDays(week, 7)
    ) {
      const progress = weekProgress(habit, logs, week, weekStart, partialKeepsStreak, today);
      if (progress?.met) {
        run += 1;
        best = Math.max(best, run);
        lastCounted = week;
      } else if (week === currentWeek && (pending || !weekOver)) {
        // The week is not over: it may still be met.
      } else {
        run = 0;
        lastCounted = null;
      }
    }
    return { current: run, best, unit, lastCounted };
  }

  for (const date of occurrencesBetween(habit, habit.startDate, today)) {
    const effect = streakEffect(logs.get(date), habit.targetValue, partialKeepsStreak);
    if (effect === 'counts') {
      run += 1;
      best = Math.max(best, run);
      lastCounted = date;
    } else if (effect === 'neutral') {
      // A deliberate pass: keep the run as it is.
    } else if (date === today && pending) {
      // Today is not decided yet.
    } else {
      run = 0;
      lastCounted = null;
    }
  }
  return { current: run, best, unit, lastCounted };
}

/** Streak up to and including `date`, as it stood at the end of that day (or week). */
export function streakAsOf(
  habit: HabitCore,
  logs: LogMap,
  date: LogicalDate,
  options: Omit<StreakOptions, 'today'>,
): HabitStreak {
  return computeHabitStreak(habit, logs, { ...options, today: date });
}

/** Does the occurrence at `date` count (for a weekly target: is that week met up to `date`)? */
export function isPeriodCounted(
  habit: HabitCore,
  logs: LogMap,
  date: LogicalDate,
  weekStart: WeekStart,
  partialKeepsStreak: boolean,
): boolean {
  if (habit.schedule.type === 'times_per_week') {
    return weekProgress(habit, logs, date, weekStart, partialKeepsStreak, date)?.met ?? false;
  }
  return streakEffect(logs.get(date), habit.targetValue, partialKeepsStreak) === 'counts';
}

/**
 * Did changing the logs from `before` to `after` just *complete* the occurrence (or week) of
 * `date`? Only then can the log reach a streak milestone: adding a 4th log to a week that was
 * already met, or re-saving a day that already counted, does not.
 */
export function completesPeriod(
  habit: HabitCore,
  before: LogMap,
  after: LogMap,
  date: LogicalDate,
  options: Omit<StreakOptions, 'today' | 'pendingToday'>,
): boolean {
  const { weekStart, partialKeepsStreak } = options;
  return (
    !isPeriodCounted(habit, before, date, weekStart, partialKeepsStreak) &&
    isPeriodCounted(habit, after, date, weekStart, partialKeepsStreak)
  );
}

/**
 * Would closing `closedDate` break a streak that is alive right now? A streak of 0 has nothing to
 * lose, so it never needs a freeze. For weekly targets only the last day of the week decides.
 */
export function breaksOnClose(
  habit: HabitCore,
  logs: LogMap,
  closedDate: LogicalDate,
  options: Omit<StreakOptions, 'today' | 'pendingToday'>,
): boolean {
  const { weekStart, partialKeepsStreak } = options;
  if (closedDate < habit.startDate) return false;
  const streakThrough = (until: LogicalDate): number =>
    computeHabitStreak(habit, logs, {
      today: until,
      weekStart,
      partialKeepsStreak,
      pendingToday: false,
    }).current;

  if (habit.schedule.type === 'times_per_week') {
    if (closedDate !== endOfWeek(closedDate, weekStart)) return false;
    const progress = weekProgress(
      habit,
      logs,
      closedDate,
      weekStart,
      partialKeepsStreak,
      closedDate,
    );
    if (progress?.met) return false;
    return streakThrough(addDays(startOfWeek(closedDate, weekStart), -1)) >= 1;
  }

  if (!isScheduledOn(habit, closedDate)) return false;
  if (streakEffect(logs.get(closedDate), habit.targetValue, partialKeepsStreak) !== 'breaks') {
    return false;
  }
  return streakThrough(addDays(closedDate, -1)) >= 1;
}
