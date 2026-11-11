/**
 * The Pomodoro cycle (docs/features/reviews-journal-focus.md "Focus mode"): after each finished
 * focus session comes a short break; every `longEvery`-th one a long break, which starts the
 * cycle again. Breaks are timestamps too, so they keep time while the window is hidden. Pure.
 */

export type BreakKind = 'short' | 'long';

export interface BreakState {
  kind: BreakKind;
  startedAt: string;
  minutes: number;
}

export interface CycleSettings {
  shortMinutes: number;
  longMinutes: number;
  longEvery: number;
}

/** The break that follows a finished session, given the sessions finished in this cycle (it included). */
export function breakAfter(
  finishedInCycle: number,
  settings: CycleSettings,
): { kind: BreakKind; minutes: number } {
  const long = finishedInCycle > 0 && finishedInCycle >= settings.longEvery;
  return long
    ? { kind: 'long', minutes: settings.longMinutes }
    : { kind: 'short', minutes: settings.shortMinutes };
}

/** The cycle count once a break of this kind has started: a long break starts a new cycle. */
export function cycleAfterBreak(kind: BreakKind, finishedInCycle: number): number {
  return kind === 'long' ? 0 : finishedInCycle;
}

export function breakEndMs(state: Pick<BreakState, 'startedAt' | 'minutes'>): number {
  return Date.parse(state.startedAt) + state.minutes * 60_000;
}

export function breakRemainingSeconds(
  state: Pick<BreakState, 'startedAt' | 'minutes'>,
  nowMs: number,
): number {
  return Math.max(0, Math.ceil((breakEndMs(state) - nowMs) / 1000));
}

/**
 * How a session that is stopped before its planned end is recorded. With "strict" on it is
 * `abandoned` and earns nothing; otherwise it is `stopped` and keeps the XP of its full minutes.
 */
export function earlyStopOutcome(strict: boolean): {
  reason: 'abandoned' | 'stopped';
  paysXp: boolean;
} {
  return strict ? { reason: 'abandoned', paysXp: false } : { reason: 'stopped', paysXp: true };
}
