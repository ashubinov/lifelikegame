/**
 * XP charts: stacked XP by source, the level progression line and the XP-per-day heatmap.
 */
import { totalXpForLevel, type LevelCurve } from '../gamification/levels';
import { addDays, type LogicalDate, type WeekStart } from '../time';
import { bucketKeys, sumIntoBuckets } from './buckets';
import type { DateRange, Granularity } from './range';
import {
  XP_GROUPS,
  type HeatmapView,
  type LevelProgressView,
  type LevelUpRow,
  type XpDayReasonRow,
  type XpGroup,
  type XpReason,
  type XpStackView,
} from './types';

const GROUP_BY_REASON: Record<XpReason, XpGroup> = {
  task: 'tasks',
  subtask: 'tasks',
  habit: 'habits',
  streak_bonus: 'habits',
  milestone: 'goals',
  goal: 'goals',
  achievement: 'achievements',
  review: 'other',
  focus: 'other',
  skill_resource: 'other',
  manual: 'other',
  proposal: 'other',
  penalty_overdue: 'penalties',
  penalty_habit_miss: 'penalties',
  skill_decay: 'penalties',
};

/** The legend group an XP reason belongs to. */
export function xpGroupOf(reason: XpReason): XpGroup {
  return GROUP_BY_REASON[reason];
}

/** XP per bucket, stacked by source; penalties stay negative so they hang below the axis. */
export function buildXpStack(
  rows: readonly XpDayReasonRow[],
  range: DateRange,
  granularity: Granularity,
  weekStart: WeekStart,
): XpStackView {
  const keys = bucketKeys(range, granularity, weekStart);
  const series = XP_GROUPS.map((group) => ({
    group,
    values: sumIntoBuckets(
      rows.filter((row) => xpGroupOf(row.reason) === group).map((row) => [row.date, row.total]),
      range,
      granularity,
      weekStart,
    ),
  })).filter((entry) => entry.values.some((value) => value !== 0));
  const total = series.reduce((sum, entry) => sum + entry.values.reduce((a, b) => a + b, 0), 0);
  return {
    granularity,
    keys,
    series,
    total,
    csv: {
      name: 'xp-over-time',
      header: ['period_start', ...XP_GROUPS, 'total'],
      rows: keys.map((key, index) => {
        const cells = XP_GROUPS.map(
          (group) => series.find((entry) => entry.group === group)?.values[index] ?? 0,
        );
        return [key, ...cells, cells.reduce((a, b) => a + b, 0)];
      }),
    },
  };
}

/** Total XP per logical date (all groups). */
export function dailyXp(rows: readonly XpDayReasonRow[]): Map<LogicalDate, number> {
  const byDate = new Map<LogicalDate, number>();
  for (const row of rows) byDate.set(row.date, (byDate.get(row.date) ?? 0) + row.total);
  return byDate;
}

const MAX_THRESHOLD_LINES = 12;

/**
 * Cumulative XP over the range with the level thresholds it crosses as guide lines and the
 * recorded level-ups as markers. `startTotal` is the XP held before the range began.
 */
export function buildLevelProgress(
  rows: readonly XpDayReasonRow[],
  range: DateRange,
  startTotal: number,
  curve: LevelCurve,
  levelUps: readonly LevelUpRow[],
  granularity: Granularity,
  weekStart: WeekStart,
): LevelProgressView {
  const perDay = dailyXp(rows);
  const keys = bucketKeys(range, granularity, weekStart);
  const perBucket = sumIntoBuckets(perDay, range, granularity, weekStart);
  // The point of a bucket sits on its last day inside the range, so the line ends on `range.to`.
  const points: { date: LogicalDate; total: number }[] = [];
  let running = startTotal;
  keys.forEach((_key, index) => {
    running += perBucket[index] ?? 0;
    const next = keys[index + 1];
    const last = next ? addDays(next, -1) : range.to;
    points.push({ date: last < range.to ? last : range.to, total: running });
  });

  const low = Math.min(startTotal, ...points.map((point) => point.total));
  const high = Math.max(startTotal, ...points.map((point) => point.total));
  const thresholds: { level: number; xp: number }[] = [];
  for (let level = 2; level <= 400; level += 1) {
    const xp = totalXpForLevel(level, curve);
    if (xp > high) break;
    if (xp > low) thresholds.push({ level, xp });
  }
  const step = Math.ceil(thresholds.length / MAX_THRESHOLD_LINES);
  const shown = step > 1 ? thresholds.filter((_, index) => index % step === 0) : thresholds;

  const markers = levelUps.filter((up) => up.date >= range.from && up.date <= range.to);
  return {
    points,
    thresholds: shown,
    markers,
    csv: {
      name: 'level-progression',
      header: ['date', 'total_xp'],
      rows: points.map((point) => [point.date, point.total]),
    },
  };
}

/** One cell per day of `range` for the calendar heatmap; days without XP are 0. */
export function buildXpHeatmap(rows: readonly XpDayReasonRow[], range: DateRange): HeatmapView {
  const perDay = dailyXp(rows);
  const cells: [LogicalDate, number][] = [];
  let max = 0;
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    const value = Math.max(0, perDay.get(date) ?? 0);
    max = Math.max(max, value);
    cells.push([date, value]);
  }
  return {
    range,
    cells,
    max,
    csv: { name: 'xp-per-day', header: ['date', 'xp'], rows: cells },
  };
}

/** The five shades of a calendar heatmap: 0 is "nothing", 4 is the busiest quarter of days. */
export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Upper bounds of shades 1–3 (shade 4 is everything above): the quartiles of the days that have
 * something in them. Quartiles instead of "a quarter of the maximum" so that one huge day (an
 * achievement worth 1,000 XP) does not wash every other day out to the palest shade.
 */
export function heatThresholds(values: readonly number[]): [number, number, number] {
  const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [0, 0, 0];
  const at = (share: number): number => sorted[Math.floor((sorted.length - 1) * share)] ?? 0;
  return [at(0.25), at(0.5), at(0.75)];
}

export function heatLevel(value: number, thresholds: readonly [number, number, number]): HeatLevel {
  if (value <= 0) return 0;
  if (value <= thresholds[0]) return 1;
  if (value <= thresholds[1]) return 2;
  if (value <= thresholds[2]) return 3;
  return 4;
}
