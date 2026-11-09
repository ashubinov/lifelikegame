import { describe, expect, it } from 'vitest';
import { bucketKeys, bucketStart, nextBucket, sumIntoBuckets } from './buckets';
import {
  MAX_RANGE_DAYS,
  granularityFor,
  previousRange,
  rangeDays,
  resolveRange,
  type StatsRangeSpec,
} from './range';

const spec = (preset: StatsRangeSpec['preset'], from?: string, to?: string): StatsRangeSpec => ({
  preset,
  from: from ?? null,
  to: to ?? null,
});

describe('resolveRange', () => {
  const today = '2026-11-09';

  it('counts the presets back from today, inclusive', () => {
    expect(resolveRange(spec('7d'), today, '2026-01-01')).toEqual({
      from: '2026-11-03',
      to: today,
    });
    expect(rangeDays(resolveRange(spec('30d'), today, '2026-01-01'))).toBe(30);
    expect(rangeDays(resolveRange(spec('90d'), today, '2026-01-01'))).toBe(90);
    expect(rangeDays(resolveRange(spec('year'), today, '2026-01-01'))).toBe(365);
  });

  it('"all" starts on the first day with data', () => {
    expect(resolveRange(spec('all'), today, '2025-03-01')).toEqual({
      from: '2025-03-01',
      to: today,
    });
    // A first day in the future (clock set back) still gives a valid one-day range.
    expect(resolveRange(spec('all'), today, '2027-01-01')).toEqual({ from: today, to: today });
  });

  it('repairs a custom range instead of failing', () => {
    expect(resolveRange(spec('custom', '2026-10-01', '2026-10-10'), today, '2026-01-01')).toEqual({
      from: '2026-10-01',
      to: '2026-10-10',
    });
    // Reversed ends are swapped, the future is cut at today.
    expect(resolveRange(spec('custom', '2026-10-10', '2026-10-01'), today, '2026-01-01')).toEqual({
      from: '2026-10-01',
      to: '2026-10-10',
    });
    expect(resolveRange(spec('custom', '2026-11-01', '2027-05-01'), today, '2026-01-01')).toEqual({
      from: '2026-11-01',
      to: today,
    });
    // Missing ends fall back to the last 30 days.
    expect(resolveRange(spec('custom'), today, '2026-01-01')).toEqual({
      from: '2026-10-11',
      to: today,
    });
  });

  it('caps the length of a custom range', () => {
    const range = resolveRange(spec('custom', '1990-01-01', today), today, '2026-01-01');
    expect(rangeDays(range)).toBe(MAX_RANGE_DAYS);
    expect(range.to).toBe(today);
  });
});

describe('previousRange', () => {
  it('is the same number of days right before the range', () => {
    const range = { from: '2026-10-11', to: '2026-11-09' };
    const previous = previousRange(range, spec('30d'));
    expect(previous).toEqual({ from: '2026-09-11', to: '2026-10-10' });
    expect(previous && rangeDays(previous)).toBe(rangeDays(range));
  });

  it('does not exist for "all"', () => {
    expect(previousRange({ from: '2025-01-01', to: '2026-11-09' }, spec('all'))).toBeNull();
  });
});

describe('granularityFor', () => {
  it('widens the buckets as the range grows', () => {
    expect(granularityFor(7)).toBe('day');
    expect(granularityFor(90)).toBe('day');
    expect(granularityFor(365)).toBe('week');
    expect(granularityFor(730)).toBe('month');
  });
});

describe('buckets', () => {
  it('starts weeks on the configured day and months on the 1st', () => {
    // 2026-11-09 is a Monday.
    expect(bucketStart('2026-11-12', 'week', 'monday')).toBe('2026-11-09');
    expect(bucketStart('2026-11-12', 'week', 'sunday')).toBe('2026-11-08');
    expect(bucketStart('2026-11-12', 'month', 'monday')).toBe('2026-11-01');
    expect(nextBucket('2026-01-31', 'month')).toBe('2026-02-28');
    expect(nextBucket('2026-11-09', 'week')).toBe('2026-11-16');
  });

  it('covers the range with consecutive keys, the first may start before it', () => {
    const keys = bucketKeys({ from: '2026-11-04', to: '2026-11-18' }, 'week', 'monday');
    expect(keys).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
  });

  it('sums values into buckets and ignores days outside the range', () => {
    const range = { from: '2026-11-04', to: '2026-11-18' };
    const values = sumIntoBuckets(
      [
        ['2026-11-03', 100], // before the range
        ['2026-11-04', 1],
        ['2026-11-08', 2],
        ['2026-11-09', 4],
        ['2026-11-18', 8],
        ['2026-11-19', 100], // after the range
      ],
      range,
      'week',
      'monday',
    );
    expect(values).toEqual([3, 4, 8]);
  });

  it('keeps zeros for empty buckets', () => {
    const values = sumIntoBuckets([], { from: '2026-11-01', to: '2026-11-03' }, 'day', 'monday');
    expect(values).toEqual([0, 0, 0]);
  });
});
