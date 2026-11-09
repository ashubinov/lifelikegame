import { describe, expect, it } from 'vitest';
import {
  clampPlannedMinutes,
  elapsedMinutes,
  focusXp,
  formatCountdown,
  isDue,
  plannedEndMs,
  remainingSeconds,
} from './rules';

const START = Date.UTC(2026, 10, 9, 10, 0, 0);
const minutes = (n: number): number => START + n * 60_000;

describe('focus timing', () => {
  it('counts whole minutes and never more than the plan', () => {
    expect(elapsedMinutes(START, minutes(0) + 59_000, 25)).toBe(0);
    expect(elapsedMinutes(START, minutes(7) + 30_000, 25)).toBe(7);
    // A timer left running overnight is still just the planned 25 minutes.
    expect(elapsedMinutes(START, minutes(600), 25)).toBe(25);
    // A clock set back gives zero, not a negative number.
    expect(elapsedMinutes(START, START - 5000, 25)).toBe(0);
  });

  it('counts down from timestamps', () => {
    expect(remainingSeconds(START, 25, START)).toBe(25 * 60);
    expect(remainingSeconds(START, 25, minutes(24) + 30_500)).toBe(30);
    expect(remainingSeconds(START, 25, minutes(30))).toBe(0);
    expect(isDue(START, 25, minutes(25) - 1)).toBe(false);
    expect(isDue(START, 25, minutes(25))).toBe(true);
    expect(plannedEndMs(START, 25)).toBe(minutes(25));
  });
});

describe('focusXp', () => {
  it('pays per five full minutes plus a bonus for finishing', () => {
    expect(focusXp(25, true, 1)).toBe(5 + 5);
    expect(focusXp(25, false, 1)).toBe(5);
    expect(focusXp(4, false, 1)).toBe(0);
    expect(focusXp(4, true, 1)).toBe(5);
    expect(focusXp(50, true, 2)).toBe(20 + 5);
  });

  it('pays nothing for an empty session or when the rate is 0 and it was stopped', () => {
    expect(focusXp(0, true, 1)).toBe(0);
    expect(focusXp(30, false, 0)).toBe(0);
  });
});

describe('helpers', () => {
  it('clamps the planned length', () => {
    expect(clampPlannedMinutes(0)).toBe(1);
    expect(clampPlannedMinutes(25.4)).toBe(25);
    expect(clampPlannedMinutes(1000)).toBe(180);
    expect(clampPlannedMinutes(Number.NaN)).toBe(1);
  });

  it('formats a countdown', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(65)).toBe('01:05');
    expect(formatCountdown(25 * 60)).toBe('25:00');
    expect(formatCountdown(3723)).toBe('1:02:03');
  });
});
