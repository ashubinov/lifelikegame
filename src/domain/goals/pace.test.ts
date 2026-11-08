import { describe, expect, it } from 'vitest';
import {
  computePace,
  expectedProgress,
  ON_TRACK_TOLERANCE,
  paceStatus,
  SLIGHTLY_BEHIND_TOLERANCE,
} from './pace';

describe('expectedProgress', () => {
  it('is the share of the period that has passed', () => {
    expect(expectedProgress('2026-01-01', '2026-01-21', '2026-01-11')).toBe(0.5);
    expect(expectedProgress('2026-01-01', '2026-01-21', '2026-01-01')).toBe(0);
    expect(expectedProgress('2026-01-01', '2026-01-21', '2026-01-21')).toBe(1);
  });

  it('is clamped before the start and after the target', () => {
    expect(expectedProgress('2026-02-01', '2026-03-01', '2026-01-15')).toBe(0);
    expect(expectedProgress('2026-02-01', '2026-03-01', '2026-04-15')).toBe(1);
  });

  it('handles a zero-length period', () => {
    expect(expectedProgress('2026-02-01', '2026-02-01', '2026-01-31')).toBe(0);
    expect(expectedProgress('2026-02-01', '2026-02-01', '2026-02-01')).toBe(1);
  });
});

describe('paceStatus boundaries (docs/features/goals.md)', () => {
  it('is on track at exactly expected − 5%', () => {
    expect(ON_TRACK_TOLERANCE).toBe(0.05);
    expect(paceStatus(0.45, 0.5)).toBe('on_track');
    expect(paceStatus(0.5, 0.5)).toBe('on_track');
    expect(paceStatus(0.9, 0.5)).toBe('on_track'); // ahead of schedule
  });

  it('is slightly behind just below that, up to expected − 15% inclusive', () => {
    expect(SLIGHTLY_BEHIND_TOLERANCE).toBe(0.15);
    expect(paceStatus(0.449, 0.5)).toBe('slightly_behind');
    expect(paceStatus(0.35, 0.5)).toBe('slightly_behind');
  });

  it('is behind beyond 15%', () => {
    expect(paceStatus(0.349, 0.5)).toBe('behind');
    expect(paceStatus(0, 1)).toBe('behind');
  });

  it('is not thrown off by floating-point noise at the limits', () => {
    // 0.3 − 0.15 and 0.7 − 0.05 are inexact in binary floating point.
    expect(paceStatus(0.15, 0.3)).toBe('slightly_behind');
    expect(paceStatus(0.65, 0.7)).toBe('on_track');
    expect(paceStatus(0.55, 0.7)).toBe('slightly_behind');
  });
});

describe('computePace', () => {
  const base = { startDate: '2026-01-01', targetDate: '2026-01-21', today: '2026-01-11' };

  it('compares progress with the elapsed share and reports the days left', () => {
    const pace = computePace({ ...base, progress: 0.2 });
    expect(pace).toMatchObject({
      status: 'behind',
      expected: 0.5,
      progress: 0.2,
      daysLeft: 10,
      overdue: false,
    });
  });

  it('flags a passed deadline: the whole period has elapsed, so anything short of done lags', () => {
    expect(computePace({ ...base, today: '2026-01-25', progress: 0.5 })).toMatchObject({
      status: 'behind',
      daysLeft: -4,
      overdue: true,
      expected: 1,
    });
    expect(computePace({ ...base, today: '2026-01-25', progress: 0.9 })?.status).toBe(
      'slightly_behind',
    );
  });

  it('is not overdue on the target day itself', () => {
    expect(computePace({ ...base, today: '2026-01-21', progress: 1 })).toMatchObject({
      overdue: false,
      daysLeft: 0,
      status: 'on_track',
    });
  });

  it('is null without a deadline or a start', () => {
    expect(computePace({ ...base, targetDate: null, progress: 0.5 })).toBeNull();
    expect(computePace({ ...base, startDate: null, progress: 0.5 })).toBeNull();
  });
});
