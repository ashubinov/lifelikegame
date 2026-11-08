import { describe, expect, it } from 'vitest';
import { sumAmounts, weeklyBuckets } from './stats';

describe('weeklyBuckets', () => {
  // 2026-11-11 is a Wednesday; its Monday-based week starts on 2026-11-09.
  const today = '2026-11-11';

  it('returns the last N weeks, oldest first, ending with this week', () => {
    const buckets = weeklyBuckets([], today, 3);
    expect(buckets.map((bucket) => bucket.start)).toEqual([
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
    ]);
    expect(buckets.every((bucket) => bucket.value === 0)).toBe(true);
  });

  it('sums entries into their week and ignores anything outside the range', () => {
    const buckets = weeklyBuckets(
      [
        { date: '2026-11-09', amount: 5 },
        { date: '2026-11-11', amount: 7 },
        { date: '2026-11-03', amount: 2 },
        { date: '2026-10-20', amount: 100 }, // too old
        { date: '2026-11-16', amount: 100 }, // next week
      ],
      today,
      3,
    );
    expect(buckets.map((bucket) => bucket.value)).toEqual([0, 2, 12]);
  });

  it('respects the first day of the week', () => {
    const sunday = weeklyBuckets([{ date: '2026-11-08', amount: 4 }], today, 2, 'sunday');
    expect(sunday.map((bucket) => bucket.start)).toEqual(['2026-11-01', '2026-11-08']);
    expect(sunday.map((bucket) => bucket.value)).toEqual([0, 4]);
  });

  it('always has at least one week', () => {
    expect(weeklyBuckets([], today, 0)).toHaveLength(1);
  });

  it('sums amounts', () => {
    expect(
      sumAmounts([
        { date: '2026-11-01', amount: 3 },
        { date: '2026-11-02', amount: 4 },
      ]),
    ).toBe(7);
    expect(sumAmounts([])).toBe(0);
  });
});
