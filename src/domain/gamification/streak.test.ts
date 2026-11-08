import { describe, expect, it } from 'vitest';
import {
  activeDaysFromCounts,
  computeStreak,
  longestRun,
  runEndingAt,
  streakBefore,
} from './streak';

const days = (...dates: string[]): Set<string> => new Set(dates);

describe('computeStreak (§4.1)', () => {
  it('is 0 with no activity', () => {
    expect(computeStreak(days(), '2026-11-07')).toEqual({
      current: 0,
      best: 0,
      activeToday: false,
      lastActiveDate: null,
    });
  });

  it('counts consecutive active days ending today', () => {
    const info = computeStreak(days('2026-11-05', '2026-11-06', '2026-11-07'), '2026-11-07');
    expect(info).toMatchObject({ current: 3, activeToday: true, lastActiveDate: '2026-11-07' });
  });

  it('keeps the streak alive while today is not active yet (ends yesterday)', () => {
    const info = computeStreak(days('2026-11-05', '2026-11-06'), '2026-11-07');
    expect(info).toMatchObject({ current: 2, activeToday: false, lastActiveDate: '2026-11-06' });
  });

  it('breaks when a whole day was skipped', () => {
    const info = computeStreak(days('2026-11-04', '2026-11-05'), '2026-11-07');
    expect(info.current).toBe(0);
    expect(info.best).toBe(2);
  });

  it('reports the longest historic run as best', () => {
    const active = days(
      '2026-10-01',
      '2026-10-02',
      '2026-10-03',
      '2026-10-04',
      '2026-11-06',
      '2026-11-07',
    );
    expect(computeStreak(active, '2026-11-07')).toMatchObject({ current: 2, best: 4 });
  });

  it('crosses month and year boundaries', () => {
    const active = days('2026-12-30', '2026-12-31', '2027-01-01');
    expect(computeStreak(active, '2027-01-01').current).toBe(3);
  });
});

describe('helpers', () => {
  it('activeDaysFromCounts applies streak.min_actions', () => {
    const counts = { '2026-11-05': 1, '2026-11-06': 3, '2026-11-07': 0 };
    expect([...activeDaysFromCounts(counts, 1)].sort()).toEqual(['2026-11-05', '2026-11-06']);
    expect([...activeDaysFromCounts(counts, 2)]).toEqual(['2026-11-06']);
    expect([...activeDaysFromCounts(new Map(Object.entries(counts)), 3)]).toEqual(['2026-11-06']);
  });

  it('runEndingAt and longestRun', () => {
    const active = days('2026-11-01', '2026-11-02', '2026-11-04');
    expect(runEndingAt(active, '2026-11-02')).toBe(2);
    expect(runEndingAt(active, '2026-11-03')).toBe(0);
    expect(longestRun(active)).toBe(2);
    expect(longestRun(days())).toBe(0);
  });

  it('streakBefore ignores the day itself, so un-check/re-check is stable', () => {
    const withToday = days('2026-11-05', '2026-11-06', '2026-11-07');
    const withoutToday = days('2026-11-05', '2026-11-06');
    expect(streakBefore(withToday, '2026-11-07')).toBe(2);
    expect(streakBefore(withoutToday, '2026-11-07')).toBe(2);
  });
});
