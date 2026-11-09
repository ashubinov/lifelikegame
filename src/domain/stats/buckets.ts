/**
 * Time buckets for the charts: a bucket is identified by its first day. Weeks start on the
 * configured week-start day, months on the 1st. A bucket may begin before the range does (the
 * first week of a 30-day range); only days inside the range are ever counted into it.
 */
import { addDays, addMonths, startOfWeek, type LogicalDate, type WeekStart } from '../time';
import type { DateRange, Granularity } from './range';

/** The first day of the bucket that contains `date`. */
export function bucketStart(
  date: LogicalDate,
  granularity: Granularity,
  weekStart: WeekStart,
): LogicalDate {
  if (granularity === 'day') return date;
  if (granularity === 'week') return startOfWeek(date, weekStart);
  return `${date.slice(0, 7)}-01`;
}

/** The first day of the bucket that follows the one starting at `key`. */
export function nextBucket(key: LogicalDate, granularity: Granularity): LogicalDate {
  if (granularity === 'day') return addDays(key, 1);
  if (granularity === 'week') return addDays(key, 7);
  return addMonths(key, 1);
}

/** Consecutive bucket keys that together cover the range. */
export function bucketKeys(
  range: DateRange,
  granularity: Granularity,
  weekStart: WeekStart,
): LogicalDate[] {
  const keys: LogicalDate[] = [];
  for (
    let key = bucketStart(range.from, granularity, weekStart);
    key <= range.to;
    key = nextBucket(key, granularity)
  ) {
    keys.push(key);
  }
  return keys;
}

/**
 * Sums `(date, value)` pairs into buckets. Dates outside the range are ignored. Returns one value
 * per key of `bucketKeys(range, …)`, zero where nothing happened.
 */
export function sumIntoBuckets(
  entries: Iterable<readonly [LogicalDate, number]>,
  range: DateRange,
  granularity: Granularity,
  weekStart: WeekStart,
): number[] {
  const keys = bucketKeys(range, granularity, weekStart);
  const index = new Map(keys.map((key, position) => [key, position]));
  const values = keys.map(() => 0);
  for (const [date, value] of entries) {
    if (date < range.from || date > range.to) continue;
    const position = index.get(bucketStart(date, granularity, weekStart));
    if (position !== undefined) values[position] = (values[position] ?? 0) + value;
  }
  return values;
}
