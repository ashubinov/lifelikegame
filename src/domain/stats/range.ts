/**
 * The Stats page's date range (docs/features/stats-and-dashboard.md "Stats page"): the global
 * selector (7d / 30d / 90d / year / all / custom), the previous period it is compared with, and
 * how coarse the time axis of the charts should be. Pure: "today" and the first day with data
 * are passed in.
 */
import { z } from 'zod';
import { addDays, diffDays, isLogicalDate, type LogicalDate } from '../time';

export const STATS_RANGE_PRESETS = ['7d', '30d', '90d', 'year', 'all', 'custom'] as const;
export type StatsRangePreset = (typeof STATS_RANGE_PRESETS)[number];

/** The longest span a custom range may cover; longer ones are cut at the end. */
export const MAX_RANGE_DAYS = 3660;

const logicalDate = z.string().refine(isLogicalDate, 'Expected a real date as YYYY-MM-DD');

/** What the user picked: stored in the `stats.range` setting. */
export const statsRangeSpecSchema = z.object({
  preset: z.enum(STATS_RANGE_PRESETS),
  /** Only for `custom`. */
  from: logicalDate.nullable(),
  to: logicalDate.nullable(),
});
export type StatsRangeSpec = z.infer<typeof statsRangeSpecSchema>;

export const DEFAULT_RANGE_SPEC: StatsRangeSpec = { preset: '30d', from: null, to: null };

/** A resolved, inclusive span of logical days. */
export interface DateRange {
  from: LogicalDate;
  to: LogicalDate;
}

/** Number of days in the range (inclusive). */
export function rangeDays(range: DateRange): number {
  return diffDays(range.from, range.to) + 1;
}

const PRESET_DAYS = { '7d': 7, '30d': 30, '90d': 90, year: 365 } as const;

/**
 * The concrete days for a selection. `firstDate` is the first day that has any data (or the day
 * the installation started): "all" begins there. A custom range with a missing or reversed end is
 * repaired (swapped, clamped to today, cut at `MAX_RANGE_DAYS`) instead of failing.
 */
export function resolveRange(
  spec: StatsRangeSpec,
  today: LogicalDate,
  firstDate: LogicalDate,
): DateRange {
  if (spec.preset === 'all') {
    return { from: firstDate < today ? firstDate : today, to: today };
  }
  if (spec.preset === 'custom') {
    let from = spec.from ?? addDays(today, -29);
    let to = spec.to ?? today;
    if (from > to) [from, to] = [to, from];
    if (to > today) to = today;
    if (from > to) from = to;
    if (diffDays(from, to) + 1 > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
    return { from, to };
  }
  return { from: addDays(today, -(PRESET_DAYS[spec.preset] - 1)), to: today };
}

/**
 * The period of the same length that ends the day before `range` starts. `null` for "all": there
 * is nothing before it to compare with.
 */
export function previousRange(range: DateRange, spec: StatsRangeSpec): DateRange | null {
  if (spec.preset === 'all') return null;
  const length = rangeDays(range);
  return { from: addDays(range.from, -length), to: addDays(range.from, -1) };
}

export type Granularity = 'day' | 'week' | 'month';

/** Days → bar width: daily bars up to ~3 months, weekly up to ~13 months, monthly beyond. */
export function granularityFor(days: number): Granularity {
  if (days <= 100) return 'day';
  if (days <= 400) return 'week';
  return 'month';
}
