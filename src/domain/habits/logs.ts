/**
 * Habit log semantics: which status a value earns, what counts towards a streak and how far back
 * a day may still be logged (docs/04-gamification.md §1.3, docs/features/habits.md "Logic").
 */
import { diffDays, type LogicalDate } from '../time';
import { PARTIAL_STREAK_SHARE, type HabitKind, type HabitLogStatus, type LogCore } from './types';

/** `done` once the target is reached; any smaller positive value is `partial`; 0 means "no log". */
export function statusForValue(
  kind: HabitKind,
  targetValue: number,
  value: number,
): Extract<HabitLogStatus, 'done' | 'partial'> | null {
  if (kind === 'boolean') return value > 0 ? 'done' : null;
  if (value <= 0) return null;
  return value >= targetValue ? 'done' : 'partial';
}

/** Share of the target reached, capped at 1 (boolean habits are 0 or 1). */
export function progressShare(kind: HabitKind, targetValue: number, value: number): number {
  if (value <= 0) return 0;
  if (kind === 'boolean') return 1;
  return Math.min(value / targetValue, 1);
}

/**
 * Does the log count as "done" for streaks and rates? `partial` only does so when the setting
 * `habits.partial_keeps_streak` is on AND at least half of the target was reached.
 */
export function countsAsDone(
  log: LogCore,
  targetValue: number,
  partialKeepsStreak: boolean,
): boolean {
  switch (log.status) {
    case 'done':
    case 'frozen':
      return true;
    case 'partial':
      return partialKeepsStreak && log.value >= targetValue * PARTIAL_STREAK_SHARE;
    case 'skipped':
      return false;
  }
}

export type StreakEffect = 'counts' | 'neutral' | 'breaks';

/**
 * What an occurrence does to a streak: a counted log extends it, a skipped day is neutral (a
 * deliberate pass, excluded from rates too), anything else — no log, an insufficient partial —
 * breaks it.
 */
export function streakEffect(
  log: LogCore | undefined,
  targetValue: number,
  partialKeepsStreak: boolean,
): StreakEffect {
  if (!log) return 'breaks';
  if (log.status === 'skipped') return 'neutral';
  return countsAsDone(log, targetValue, partialKeepsStreak) ? 'counts' : 'breaks';
}

/** Whole days between `date` and `today`, or `null` when `date` lies in the future. */
export function daysBack(date: LogicalDate, today: LogicalDate): number | null {
  const delta = diffDays(date, today);
  return delta < 0 ? null : delta;
}

/** Logging is allowed from today back `backfillDays` days (`habits.backfill_days`), never ahead. */
export function canLogOn(date: LogicalDate, today: LogicalDate, backfillDays: number): boolean {
  const back = daysBack(date, today);
  return back !== null && back <= backfillDays;
}
