/**
 * Focus sessions (docs/features/reviews-journal-focus.md "Focus mode", docs/04-gamification.md
 * §1.5): the timer counts timestamps, never ticks, so it stays right while the window is hidden or
 * the computer sleeps. Pure; "now" is always a parameter.
 */

export const MIN_PLANNED_MINUTES = 1;
export const MAX_PLANNED_MINUTES = 180;
/** XP is paid per this many full minutes of focus. */
export const XP_CHUNK_MINUTES = 5;
/** Extra XP for a planned session that ran to its end. */
export const COMPLETION_BONUS_XP = 5;

const MS_PER_MINUTE = 60_000;

/** Whole minutes between start and `endMs`, never more than the plan (a forgotten timer is not hours of focus). */
export function elapsedMinutes(startedAtMs: number, endMs: number, plannedMinutes: number): number {
  const whole = Math.floor(Math.max(0, endMs - startedAtMs) / MS_PER_MINUTE);
  return Math.min(whole, plannedMinutes);
}

/** Seconds until the planned end; 0 once it has passed. */
export function remainingSeconds(
  startedAtMs: number,
  plannedMinutes: number,
  nowMs: number,
): number {
  const end = startedAtMs + plannedMinutes * MS_PER_MINUTE;
  return Math.max(0, Math.ceil((end - nowMs) / 1000));
}

export function isDue(startedAtMs: number, plannedMinutes: number, nowMs: number): boolean {
  return nowMs >= startedAtMs + plannedMinutes * MS_PER_MINUTE;
}

/** The instant a session of `plannedMinutes` ends. */
export function plannedEndMs(startedAtMs: number, plannedMinutes: number): number {
  return startedAtMs + plannedMinutes * MS_PER_MINUTE;
}

/**
 * Focus XP: `per5min` for every five full minutes, plus a bonus when the planned time ran out
 * without stopping early. Zero for an empty session.
 */
export function focusXp(actualMinutes: number, completed: boolean, per5min: number): number {
  const chunks = Math.floor(actualMinutes / XP_CHUNK_MINUTES) * per5min;
  return chunks + (completed && actualMinutes > 0 ? COMPLETION_BONUS_XP : 0);
}

export function clampPlannedMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return MIN_PLANNED_MINUTES;
  return Math.min(MAX_PLANNED_MINUTES, Math.max(MIN_PLANNED_MINUTES, Math.round(minutes)));
}

/** "24:05" / "1:02:03" for a number of seconds. */
export function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${String(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
