/**
 * Pace indicator (docs/features/goals.md "Pace indicator").
 *
 * `expected = elapsed / total duration` from the start date to the target date. Compared with the
 * real progress:
 *  - progress ≥ expected − 5%   → on track
 *  - within 15% of expected     → slightly behind
 *  - worse                      → behind
 * Both limits are inclusive.
 */
import { diffDays, type LogicalDate } from '../time';
import { clamp01 } from './progress';

export type PaceStatus = 'on_track' | 'slightly_behind' | 'behind';

/** "В графике" while progress is at most this far below the expected value. */
export const ON_TRACK_TOLERANCE = 0.05;
/** "Немного отстаёт" while progress is at most this far below the expected value. */
export const SLIGHTLY_BEHIND_TOLERANCE = 0.15;

/** Guards the inclusive comparisons against floating-point noise (0.45 vs 0.5 − 0.05). */
const EPSILON = 1e-9;

export interface Pace {
  status: PaceStatus;
  /** Share of the time between start and target that has passed, 0..1. */
  expected: number;
  /** The progress it was compared with, 0..1. */
  progress: number;
  /** Whole days until the target date (negative once it has passed). */
  daysLeft: number;
  /** The target date has passed. */
  overdue: boolean;
}

/** Share of the period `[start, target]` that has elapsed by `today`, clamped to 0..1. */
export function expectedProgress(
  startDate: LogicalDate,
  targetDate: LogicalDate,
  today: LogicalDate,
): number {
  const total = diffDays(startDate, targetDate);
  if (total <= 0) return today >= targetDate ? 1 : 0;
  return clamp01(diffDays(startDate, today) / total);
}

export function paceStatus(progress: number, expected: number): PaceStatus {
  const gap = expected - progress;
  if (gap <= ON_TRACK_TOLERANCE + EPSILON) return 'on_track';
  if (gap <= SLIGHTLY_BEHIND_TOLERANCE + EPSILON) return 'slightly_behind';
  return 'behind';
}

export interface PaceInput {
  /** The start of the period; callers fall back to the creation date when the goal has none. */
  startDate: LogicalDate | null;
  targetDate: LogicalDate | null;
  progress: number;
  today: LogicalDate;
}

/** `null` when the goal has no deadline (or no start) — there is nothing to be on pace for. */
export function computePace(input: PaceInput): Pace | null {
  const { startDate, targetDate, today } = input;
  if (startDate === null || targetDate === null) return null;
  const progress = clamp01(input.progress);
  const expected = expectedProgress(startDate, targetDate, today);
  return {
    status: paceStatus(progress, expected),
    expected,
    progress,
    daysLeft: diffDays(today, targetDate),
    overdue: today > targetDate,
  };
}
