/**
 * Small aggregations for a goal's Stats tab (docs/features/goals.md "Stats"): per-day amounts
 * (XP earned, tasks finished) folded into the last N weeks.
 */
import { addDays, startOfWeek, type LogicalDate, type WeekStart } from '../time';

export interface DatedAmount {
  date: LogicalDate;
  amount: number;
}

export interface WeekBucket {
  /** The first day of the week. */
  start: LogicalDate;
  value: number;
}

/**
 * The last `weeks` weeks ending with the week of `today`, oldest first, each with the sum of the
 * amounts dated inside it. Weeks without entries are present with a value of 0.
 */
export function weeklyBuckets(
  entries: readonly DatedAmount[],
  today: LogicalDate,
  weeks: number,
  weekStart: WeekStart = 'monday',
): WeekBucket[] {
  const count = Math.max(1, Math.floor(weeks));
  const thisWeek = startOfWeek(today, weekStart);
  const buckets: WeekBucket[] = Array.from({ length: count }, (_, index) => ({
    start: addDays(thisWeek, -7 * (count - 1 - index)),
    value: 0,
  }));
  const first = buckets[0]?.start ?? thisWeek;
  const end = addDays(thisWeek, 7);
  for (const entry of entries) {
    if (entry.date < first || entry.date >= end) continue;
    const week = startOfWeek(entry.date, weekStart);
    const bucket = buckets.find((candidate) => candidate.start === week);
    if (bucket) bucket.value += entry.amount;
  }
  return buckets;
}

export function sumAmounts(entries: readonly DatedAmount[]): number {
  return entries.reduce((sum, entry) => sum + entry.amount, 0);
}
