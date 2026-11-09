/**
 * Global "active day" streak (docs/04-gamification.md §4.1).
 *
 * A logical day is *active* when the user completed at least `streak.min_actions` tasks
 * and/or habit logs on it. The current day never breaks the streak until it is closed:
 * the streak is the run of consecutive active days ending today, or ending yesterday while
 * today is still empty.
 *
 * Freeze tokens (§4.3) arrive with habits in M3; the inputs here are already plain dates, so
 * a frozen day can simply be passed in as an active one.
 */
import { addDays, type LogicalDate } from '../time';

export interface StreakInfo {
  /** Current run length (0 when there is none). */
  current: number;
  /** Longest run found in the data. */
  best: number;
  /** Whether `today` itself is already active. */
  activeToday: boolean;
  /** Last day of the current run, if any. */
  lastActiveDate: LogicalDate | null;
}

/** Days whose number of completed actions reaches `minActions`, as a set. */
function isMap(value: object): value is ReadonlyMap<LogicalDate, number> {
  return value instanceof Map;
}

export function activeDaysFromCounts(
  countsByDate: Readonly<Record<LogicalDate, number>> | ReadonlyMap<LogicalDate, number>,
  minActions = 1,
): Set<LogicalDate> {
  const entries: Iterable<readonly [LogicalDate, number]> = isMap(countsByDate)
    ? countsByDate.entries()
    : Object.entries(countsByDate);
  const active = new Set<LogicalDate>();
  for (const [date, count] of entries) {
    if (count >= Math.max(1, minActions)) active.add(date);
  }
  return active;
}

/** Consecutive active days ending exactly at `endDate` (0 if `endDate` is not active). */
export function runEndingAt(active: ReadonlySet<LogicalDate>, endDate: LogicalDate): number {
  let length = 0;
  let cursor = endDate;
  while (active.has(cursor)) {
    length += 1;
    cursor = addDays(cursor, -1);
  }
  return length;
}

/** The longest run of consecutive active days. */
export function longestRun(active: ReadonlySet<LogicalDate>): number {
  let best = 0;
  for (const date of active) {
    // Only start counting at the beginning of a run.
    if (active.has(addDays(date, -1))) continue;
    let length = 0;
    let cursor = date;
    while (active.has(cursor)) {
      length += 1;
      cursor = addDays(cursor, 1);
    }
    best = Math.max(best, length);
  }
  return best;
}

export function computeStreak(active: ReadonlySet<LogicalDate>, today: LogicalDate): StreakInfo {
  const activeToday = active.has(today);
  const yesterday = addDays(today, -1);
  const end = activeToday ? today : yesterday;
  const current = runEndingAt(active, end);
  return {
    current,
    best: Math.max(longestRun(active), current),
    activeToday,
    lastActiveDate: current > 0 ? end : null,
  };
}

/**
 * Would closing `date` break a streak that is alive? True when `date` is not active and the day
 * before it ended a run of at least one day (a streak of 0 has nothing to lose, so it never
 * spends a freeze token).
 */
export function wouldBreak(active: ReadonlySet<LogicalDate>, date: LogicalDate): boolean {
  return !active.has(date) && runEndingAt(active, addDays(date, -1)) >= 1;
}

/**
 * The streak that counts for the XP bonus of a completion on `date`: the run that ends the
 * day *before* it. Independent of what else is done on `date`, so un-checking and re-checking
 * a task yields the same bonus.
 */
export function streakBefore(active: ReadonlySet<LogicalDate>, date: LogicalDate): number {
  return runEndingAt(active, addDays(date, -1));
}
