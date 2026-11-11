import { describe, expect, it } from 'vitest';
import {
  breakAfter,
  breakEndMs,
  breakRemainingSeconds,
  cycleAfterBreak,
  earlyStopOutcome,
} from './cycle';

const settings = { shortMinutes: 5, longMinutes: 15, longEvery: 4 };

describe('focus cycle', () => {
  it('a short break after sessions 1–3, a long one after the 4th, then a new cycle', () => {
    expect(breakAfter(1, settings)).toEqual({ kind: 'short', minutes: 5 });
    expect(breakAfter(3, settings)).toEqual({ kind: 'short', minutes: 5 });
    expect(breakAfter(4, settings)).toEqual({ kind: 'long', minutes: 15 });
    expect(breakAfter(6, settings)).toEqual({ kind: 'long', minutes: 15 });
    expect(cycleAfterBreak('long', 4)).toBe(0);
    expect(cycleAfterBreak('short', 2)).toBe(2);
  });

  it('counts a break from its timestamps', () => {
    const state = { startedAt: '2026-11-11T10:00:00.000Z', minutes: 5 };
    expect(breakEndMs(state)).toBe(Date.parse('2026-11-11T10:05:00.000Z'));
    expect(breakRemainingSeconds(state, Date.parse('2026-11-11T10:04:00.500Z'))).toBe(60);
    expect(breakRemainingSeconds(state, Date.parse('2026-11-11T11:00:00.000Z'))).toBe(0);
  });

  it('strict mode abandons an early stop without XP', () => {
    expect(earlyStopOutcome(true)).toEqual({ reason: 'abandoned', paysXp: false });
    expect(earlyStopOutcome(false)).toEqual({ reason: 'stopped', paysXp: true });
  });
});
