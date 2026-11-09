/**
 * Numbers behind the habit screens: completion rate, completion by weekday, the year heatmap and
 * the value series (docs/features/habits.md "Detail view").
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
import { countsAsDone, progressShare } from './logs';
import { occurrencesBetween } from './schedule';
import type { HabitCore, HabitLogStatus, LogMap } from './types';

export interface RateOptions {
  today: LogicalDate;
  weekStart: WeekStart;
  partialKeepsStreak: boolean;
  /** Count a frozen day as done (default `true`: a freeze protects the streak). */
  countFrozen?: boolean;
}

export interface CompletionRate {
  done: number;
  scheduled: number;
  /** `done / scheduled`, or `null` when nothing was scheduled in the range. */
  rate: number | null;
}

const finish = (done: number, scheduled: number): CompletionRate => ({
  done,
  scheduled,
  rate: scheduled > 0 ? done / scheduled : null,
});

/**
 * Done (and optionally frozen) occurrences divided by scheduled occurrences in `[from, to]`.
 * Skipped days are left out of both sides; today only counts once it is done (it is still open).
 * For `times_per_week` the week targets are prorated to the part of each week inside the range.
 */
export function completionRate(
  habit: HabitCore,
  logs: LogMap,
  from: LogicalDate,
  to: LogicalDate,
  options: RateOptions,
): CompletionRate {
  const { today, weekStart, partialKeepsStreak } = options;
  const countFrozen = options.countFrozen ?? true;
  const first = from > habit.startDate ? from : habit.startDate;
  const last = to < today ? to : today;
  if (last < first) return finish(0, 0);

  if (habit.schedule.type === 'times_per_week') {
    let done = 0;
    let scheduled = 0;
    for (let week = startOfWeek(first, weekStart); week <= last; week = addDays(week, 7)) {
      const weekEnd = endOfWeek(week, weekStart);
      const lo = week > first ? week : first;
      const hi = weekEnd < last ? weekEnd : last;
      const days = diffDays(lo, hi) + 1;
      const needed = Math.max(1, Math.ceil((habit.schedule.n * days) / 7));
      let counted = 0;
      for (let day = lo; day <= hi; day = addDays(day, 1)) {
        const log = logs.get(day);
        if (!log) continue;
        if (
          log.status === 'frozen'
            ? countFrozen
            : countsAsDone(log, habit.targetValue, partialKeepsStreak)
        ) {
          counted += 1;
        }
      }
      // The week that is still running is only held against the user once it has ended.
      if (hi >= today && counted < needed) continue;
      done += Math.min(counted, needed);
      scheduled += needed;
    }
    return finish(done, scheduled);
  }

  let done = 0;
  let scheduled = 0;
  for (const date of occurrencesBetween(habit, first, last)) {
    const log = logs.get(date);
    if (log?.status === 'skipped') continue;
    const counted = log
      ? log.status === 'frozen'
        ? countFrozen
        : countsAsDone(log, habit.targetValue, partialKeepsStreak)
      : false;
    if (date === today && !counted) continue;
    scheduled += 1;
    if (counted) done += 1;
  }
  return finish(done, scheduled);
}

export interface WeekdayRate {
  /** ISO weekday, Monday = 1 … Sunday = 7. */
  weekday: number;
  done: number;
  scheduled: number;
  rate: number | null;
}

/** Completion by weekday over `[from, to]` (the bar chart in the detail view). */
export function weekdayRates(
  habit: HabitCore,
  logs: LogMap,
  from: LogicalDate,
  to: LogicalDate,
  options: RateOptions,
): WeekdayRate[] {
  const { today, partialKeepsStreak } = options;
  const countFrozen = options.countFrozen ?? true;
  const totals = Array.from({ length: 7 }, () => ({ done: 0, scheduled: 0 }));
  const last = to < today ? to : today;
  for (const date of occurrencesBetween(habit, from, last)) {
    const log = logs.get(date);
    if (log?.status === 'skipped') continue;
    const counted = log
      ? log.status === 'frozen'
        ? countFrozen
        : countsAsDone(log, habit.targetValue, partialKeepsStreak)
      : false;
    if (date === today && !counted) continue;
    const slot = totals[isoWeekday(date) - 1];
    if (!slot) continue;
    slot.scheduled += 1;
    if (counted) slot.done += 1;
  }
  return totals.map((slot, index) => ({
    weekday: index + 1,
    done: slot.done,
    scheduled: slot.scheduled,
    rate: slot.scheduled > 0 ? slot.done / slot.scheduled : null,
  }));
}

export interface HeatCell {
  date: LogicalDate;
  /** 0..1: how much of the target was reached (1 for boolean habits). */
  share: number;
  status: HabitLogStatus;
}

/** One cell per logged day in `[from, to]`, for the year heatmap. */
export function heatmapCells(
  habit: HabitCore,
  logs: LogMap,
  from: LogicalDate,
  to: LogicalDate,
): HeatCell[] {
  const cells: HeatCell[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const log = logs.get(date);
    if (!log || log.status === 'skipped') continue;
    cells.push({
      date,
      status: log.status,
      share: log.status === 'frozen' ? 0 : progressShare(habit.kind, habit.targetValue, log.value),
    });
  }
  return cells;
}

export interface ValuePoint {
  date: LogicalDate;
  value: number;
}

/** Logged values over time (count / duration habits), oldest first. */
export function valueSeries(logs: LogMap, from: LogicalDate, to: LogicalDate): ValuePoint[] {
  const points: ValuePoint[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const log = logs.get(date);
    if (log && log.status !== 'frozen' && log.status !== 'skipped') {
      points.push({ date, value: log.value });
    }
  }
  return points;
}

/** The visual state of one cell of the week grid. */
export type CellState = 'done' | 'partial' | 'frozen' | 'skipped' | 'empty' | 'unscheduled';

export function cellState(logs: LogMap, date: LogicalDate, scheduled: boolean): CellState {
  const log = logs.get(date);
  if (log) return log.status;
  return scheduled ? 'empty' : 'unscheduled';
}

/** Total number of days with a counted log (for the "N times" tile). */
export function totalDone(habit: HabitCore, logs: LogMap, partialKeepsStreak: boolean): number {
  let total = 0;
  for (const log of logs.values()) {
    if (log.status !== 'frozen' && countsAsDone(log, habit.targetValue, partialKeepsStreak)) {
      total += 1;
    }
  }
  return total;
}
