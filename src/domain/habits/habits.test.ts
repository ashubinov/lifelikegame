import { describe, expect, it } from 'vitest';
import { DEFAULT_XP_RULES } from '../gamification/xp';
import {
  HABIT_STREAK_MILESTONES,
  computeHabitXp,
  earnsFreeze,
  streakMilestoneXp,
} from '../gamification/habits';
import { activeDaysFromCounts, wouldBreak } from '../gamification/streak';
import type { WeekStart } from '../time';
import { canLogOn, countsAsDone, progressShare, statusForValue, streakEffect } from './logs';
import { isScheduledOn, occurrencesBetween, weekProgress } from './schedule';
import {
  cellState,
  completionRate,
  heatmapCells,
  totalDone,
  valueSeries,
  weekdayRates,
} from './stats';
import { breaksOnClose, completesPeriod, computeHabitStreak } from './streak';
import {
  habitPatchSchema,
  newHabitSchema,
  normalizeTarget,
  scheduleSchema,
  type HabitCore,
  type HabitLogStatus,
  type HabitSchedule,
  type LogMap,
} from './types';

// 2026-11-09 is a Monday; 2026-11-07 a Saturday.

function habit(schedule: HabitSchedule, extra: Partial<HabitCore> = {}): HabitCore {
  return { schedule, startDate: '2026-10-01', kind: 'boolean', targetValue: 1, ...extra };
}

type LogSpec = HabitLogStatus | [HabitLogStatus, number];

function logs(entries: Record<string, LogSpec>): LogMap {
  return new Map(
    Object.entries(entries).map(([date, spec]) => {
      const [status, value] = Array.isArray(spec) ? spec : [spec, 1];
      return [date, { status, value }] as const;
    }),
  );
}

const opts = (
  today: string,
  extra: { weekStart?: WeekStart; partialKeepsStreak?: boolean; pendingToday?: boolean } = {},
) => ({ today, weekStart: 'monday' as WeekStart, partialKeepsStreak: false, ...extra });

describe('schedule validation', () => {
  it('accepts every schedule type and normalises weekdays', () => {
    expect(scheduleSchema.parse({ type: 'daily' })).toEqual({ type: 'daily' });
    expect(scheduleSchema.parse({ type: 'weekdays', days: [5, 1, 5] })).toEqual({
      type: 'weekdays',
      days: [1, 5],
    });
    expect(scheduleSchema.parse({ type: 'times_per_week', n: 3 })).toEqual({
      type: 'times_per_week',
      n: 3,
    });
    expect(
      scheduleSchema.parse({ type: 'every_n_days', n: 3, anchor_date: '2026-11-01' }),
    ).toMatchObject({ n: 3 });
  });

  it('rejects impossible schedules', () => {
    expect(scheduleSchema.safeParse({ type: 'weekdays', days: [] }).success).toBe(false);
    expect(scheduleSchema.safeParse({ type: 'weekdays', days: [8] }).success).toBe(false);
    expect(scheduleSchema.safeParse({ type: 'times_per_week', n: 8 }).success).toBe(false);
    expect(
      scheduleSchema.safeParse({ type: 'every_n_days', n: 1, anchor_date: '2026-11-01' }).success,
    ).toBe(false);
    expect(
      scheduleSchema.safeParse({ type: 'every_n_days', n: 3, anchor_date: '2026-02-30' }).success,
    ).toBe(false);
  });

  it('validates new habits and patches', () => {
    expect(newHabitSchema.parse({ title: '  Run  ' }).title).toBe('Run');
    expect(() => newHabitSchema.parse({ title: ' ' })).toThrow();
    expect(() => newHabitSchema.parse({ title: 'x', reminderTime: '25:00' })).toThrow();
    expect(() => habitPatchSchema.parse({ status: 'done' })).toThrow();
    expect(normalizeTarget('boolean', 5)).toBe(1);
    expect(normalizeTarget('count', 8)).toBe(8);
    expect(normalizeTarget('count', undefined)).toBe(1);
  });
});

describe('isScheduledOn / occurrencesBetween', () => {
  it('daily habits are due every day from the start date on', () => {
    const h = habit({ type: 'daily' }, { startDate: '2026-11-05' });
    expect(isScheduledOn(h, '2026-11-04')).toBe(false);
    expect(isScheduledOn(h, '2026-11-05')).toBe(true);
    expect(occurrencesBetween(h, '2026-11-01', '2026-11-07')).toEqual([
      '2026-11-05',
      '2026-11-06',
      '2026-11-07',
    ]);
  });

  it('weekday schedules ignore the other days', () => {
    const h = habit({ type: 'weekdays', days: [1, 3, 5] });
    expect(isScheduledOn(h, '2026-11-09')).toBe(true); // Monday
    expect(isScheduledOn(h, '2026-11-10')).toBe(false);
    expect(occurrencesBetween(h, '2026-11-09', '2026-11-15')).toEqual([
      '2026-11-09',
      '2026-11-11',
      '2026-11-13',
    ]);
  });

  it('every-N-days schedules follow the anchor in both directions', () => {
    const h = habit({ type: 'every_n_days', n: 3, anchor_date: '2026-11-01' });
    expect(occurrencesBetween(h, '2026-10-28', '2026-11-08')).toEqual([
      '2026-10-29',
      '2026-11-01',
      '2026-11-04',
      '2026-11-07',
    ]);
    expect(isScheduledOn(h, '2026-11-02')).toBe(false);
  });

  it('times-per-week habits are open on every day', () => {
    const h = habit({ type: 'times_per_week', n: 2 });
    expect(occurrencesBetween(h, '2026-11-09', '2026-11-11')).toHaveLength(3);
  });

  it('is unaffected by daylight-saving changes (calendar arithmetic only)', () => {
    const h = habit({ type: 'daily' }, { startDate: '2026-01-01' });
    // Europe 29 Mar 2026, US 8 Mar 2026 and 1 Nov 2026.
    expect(occurrencesBetween(h, '2026-03-28', '2026-03-30')).toHaveLength(3);
    expect(occurrencesBetween(h, '2026-03-07', '2026-03-09')).toHaveLength(3);
    const every = habit({ type: 'every_n_days', n: 7, anchor_date: '2026-10-25' });
    expect(occurrencesBetween(every, '2026-10-25', '2026-11-15')).toEqual([
      '2026-10-25',
      '2026-11-01',
      '2026-11-08',
      '2026-11-15',
    ]);
  });
});

describe('weekProgress', () => {
  const weekly = habit({ type: 'times_per_week', n: 3 });

  it('is null for other schedules', () => {
    expect(
      weekProgress(habit({ type: 'daily' }), logs({}), '2026-11-09', 'monday', false),
    ).toBeNull();
  });

  it('counts the logs of the week and reports when the target is met', () => {
    const l = logs({ '2026-11-09': 'done', '2026-11-11': 'done' });
    expect(weekProgress(weekly, l, '2026-11-12', 'monday', false)).toMatchObject({
      done: 2,
      target: 3,
      met: false,
      weekStart: '2026-11-09',
      weekEnd: '2026-11-15',
    });
    const met = logs({ '2026-11-09': 'done', '2026-11-11': 'done', '2026-11-13': 'done' });
    expect(weekProgress(weekly, met, '2026-11-13', 'monday', false)?.met).toBe(true);
  });

  it('a frozen log covers the whole week', () => {
    const l = logs({ '2026-11-15': 'frozen' });
    expect(weekProgress(weekly, l, '2026-11-15', 'monday', false)).toMatchObject({
      done: 0,
      met: true,
    });
  });

  it('prorates the target for a habit that started mid-week', () => {
    const late = habit({ type: 'times_per_week', n: 5 }, { startDate: '2026-11-07' });
    expect(weekProgress(late, logs({}), '2026-11-07', 'monday', false)?.target).toBe(2);
  });

  it('can be limited to a point in time', () => {
    const l = logs({ '2026-11-09': 'done', '2026-11-13': 'done' });
    expect(weekProgress(weekly, l, '2026-11-15', 'monday', false, '2026-11-10')?.done).toBe(1);
  });
});

describe('log semantics', () => {
  it('derives a status from the value', () => {
    expect(statusForValue('boolean', 1, 1)).toBe('done');
    expect(statusForValue('boolean', 1, 0)).toBeNull();
    expect(statusForValue('count', 8, 8)).toBe('done');
    expect(statusForValue('count', 8, 12)).toBe('done');
    expect(statusForValue('count', 8, 3)).toBe('partial');
    expect(statusForValue('duration', 30, 0)).toBeNull();
  });

  it('measures progress as a capped share', () => {
    expect(progressShare('boolean', 1, 1)).toBe(1);
    expect(progressShare('count', 8, 4)).toBe(0.5);
    expect(progressShare('count', 8, 20)).toBe(1);
    expect(progressShare('count', 8, 0)).toBe(0);
  });

  it('a partial counts only with the setting and at least half of the target', () => {
    const half = { status: 'partial', value: 4 } as const;
    const low = { status: 'partial', value: 3 } as const;
    expect(countsAsDone(half, 8, false)).toBe(false);
    expect(countsAsDone(half, 8, true)).toBe(true);
    expect(countsAsDone(low, 8, true)).toBe(false);
    expect(countsAsDone({ status: 'frozen', value: 0 }, 8, false)).toBe(true);
    expect(countsAsDone({ status: 'skipped', value: 0 }, 8, true)).toBe(false);
  });

  it('classifies what an occurrence does to a streak', () => {
    expect(streakEffect(undefined, 1, false)).toBe('breaks');
    expect(streakEffect({ status: 'done', value: 1 }, 1, false)).toBe('counts');
    expect(streakEffect({ status: 'skipped', value: 0 }, 1, false)).toBe('neutral');
    expect(streakEffect({ status: 'partial', value: 4 }, 8, false)).toBe('breaks');
  });

  it('allows logging today and up to the backfill window, never the future', () => {
    expect(canLogOn('2026-11-07', '2026-11-07', 7)).toBe(true);
    expect(canLogOn('2026-10-31', '2026-11-07', 7)).toBe(true);
    expect(canLogOn('2026-10-30', '2026-11-07', 7)).toBe(false);
    expect(canLogOn('2026-11-08', '2026-11-07', 7)).toBe(false);
    expect(canLogOn('2026-11-06', '2026-11-07', 0)).toBe(false);
  });
});

describe('computeHabitStreak — daily', () => {
  const daily = habit({ type: 'daily' });

  it('counts consecutive done days up to today', () => {
    const l = logs({ '2026-11-05': 'done', '2026-11-06': 'done', '2026-11-07': 'done' });
    expect(computeHabitStreak(daily, l, opts('2026-11-07'))).toMatchObject({
      current: 3,
      best: 3,
      unit: 'days',
      lastCounted: '2026-11-07',
    });
  });

  it('a gap resets the current run but not the best', () => {
    const l = logs({
      '2026-11-03': 'done',
      '2026-11-04': 'done',
      '2026-11-05': 'done',
      '2026-11-07': 'done',
    });
    const streak = computeHabitStreak(daily, l, opts('2026-11-07'));
    expect(streak.current).toBe(1);
    expect(streak.best).toBe(3);
  });

  it('today never breaks the streak until the day is closed', () => {
    const l = logs({ '2026-11-05': 'done', '2026-11-06': 'done' });
    expect(computeHabitStreak(daily, l, opts('2026-11-07')).current).toBe(2);
    expect(computeHabitStreak(daily, l, opts('2026-11-07', { pendingToday: false })).current).toBe(
      0,
    );
  });

  it('a missed yesterday breaks it even when today is still open', () => {
    const l = logs({ '2026-11-04': 'done', '2026-11-05': 'done' });
    expect(computeHabitStreak(daily, l, opts('2026-11-07')).current).toBe(0);
  });

  it('frozen days keep it alive and skipped days are neutral', () => {
    const l = logs({ '2026-11-05': 'done', '2026-11-06': 'frozen', '2026-11-07': 'done' });
    expect(computeHabitStreak(daily, l, opts('2026-11-07')).current).toBe(3);
    const s = logs({ '2026-11-05': 'done', '2026-11-06': 'skipped', '2026-11-07': 'done' });
    expect(computeHabitStreak(daily, s, opts('2026-11-07')).current).toBe(2);
  });

  it('partial logs follow habits.partial_keeps_streak and the 50% rule', () => {
    const count = habit({ type: 'daily' }, { kind: 'count', targetValue: 8 });
    const l = logs({ '2026-11-05': 'done', '2026-11-06': ['partial', 4], '2026-11-07': 'done' });
    expect(computeHabitStreak(count, l, opts('2026-11-07')).current).toBe(1);
    expect(
      computeHabitStreak(count, l, opts('2026-11-07', { partialKeepsStreak: true })).current,
    ).toBe(3);
    const low = logs({ '2026-11-05': 'done', '2026-11-06': ['partial', 3], '2026-11-07': 'done' });
    expect(
      computeHabitStreak(count, low, opts('2026-11-07', { partialKeepsStreak: true })).current,
    ).toBe(1);
  });

  it('nothing counts before the start date or when the start is in the future', () => {
    const late = habit({ type: 'daily' }, { startDate: '2026-11-08' });
    expect(
      computeHabitStreak(late, logs({ '2026-11-07': 'done' }), opts('2026-11-07')),
    ).toMatchObject({
      current: 0,
      best: 0,
    });
  });
});

describe('computeHabitStreak — weekdays and every_n_days', () => {
  it('weekday schedules ignore the weekend', () => {
    const work = habit({ type: 'weekdays', days: [1, 2, 3, 4, 5] });
    // Thu 5, Fri 6, (weekend), Mon 9 — today is Monday.
    const l = logs({ '2026-11-05': 'done', '2026-11-06': 'done', '2026-11-09': 'done' });
    expect(computeHabitStreak(work, l, opts('2026-11-09')).current).toBe(3);
    // Missing the Friday breaks it even though the weekend lies in between.
    const broken = logs({ '2026-11-05': 'done', '2026-11-09': 'done' });
    expect(computeHabitStreak(work, broken, opts('2026-11-09')).current).toBe(1);
  });

  it('every-N-days schedules count only the due days', () => {
    const every = habit({ type: 'every_n_days', n: 2, anchor_date: '2026-11-01' });
    const l = logs({ '2026-11-03': 'done', '2026-11-05': 'done', '2026-11-07': 'done' });
    expect(computeHabitStreak(every, l, opts('2026-11-07')).current).toBe(3);
    // Doing it on an off day does not matter; missing a due day does.
    const missed = logs({ '2026-11-03': 'done', '2026-11-06': 'done', '2026-11-07': 'done' });
    expect(computeHabitStreak(every, missed, opts('2026-11-07')).current).toBe(1);
  });
});

describe('computeHabitStreak — times per week', () => {
  const twice = habit({ type: 'times_per_week', n: 2 });

  it('counts whole weeks in which the target was met', () => {
    const l = logs({
      '2026-10-26': 'done',
      '2026-10-30': 'done', // week of 26 Oct: met
      '2026-11-03': 'done',
      '2026-11-05': 'done', // week of 2 Nov: met
    });
    const streak = computeHabitStreak(twice, l, opts('2026-11-10'));
    expect(streak).toMatchObject({ current: 2, best: 2, unit: 'weeks' });
  });

  it('the running week cannot break the streak, and extends it once met', () => {
    const l = logs({ '2026-11-03': 'done', '2026-11-05': 'done', '2026-11-09': 'done' });
    expect(computeHabitStreak(twice, l, opts('2026-11-10')).current).toBe(1);
    const met = logs({
      '2026-11-03': 'done',
      '2026-11-05': 'done',
      '2026-11-09': 'done',
      '2026-11-10': 'done',
    });
    expect(computeHabitStreak(twice, met, opts('2026-11-10')).current).toBe(2);
  });

  it('a week that ended short breaks the streak', () => {
    const short = logs({ '2026-10-27': 'done', '2026-10-29': 'done', '2026-11-03': 'done' });
    const streak = computeHabitStreak(twice, short, opts('2026-11-10'));
    expect(streak.current).toBe(0);
    expect(streak.best).toBe(1);
  });

  it('a freeze covers a short week', () => {
    const l = logs({
      '2026-10-27': 'done',
      '2026-10-29': 'done',
      '2026-11-08': 'frozen',
      '2026-11-09': 'done',
      '2026-11-10': 'done',
    });
    expect(computeHabitStreak(twice, l, opts('2026-11-10')).current).toBe(3);
  });

  it('the week start decides which week a day belongs to', () => {
    // Sat 7 and Sun 8 Nov: one week with Monday-start, two different weeks with Sunday-start.
    const l = logs({ '2026-11-07': 'done', '2026-11-08': 'done' });
    expect(computeHabitStreak(twice, l, opts('2026-11-10')).current).toBe(1);
    expect(computeHabitStreak(twice, l, opts('2026-11-10', { weekStart: 'sunday' })).current).toBe(
      0,
    );
  });
});

describe('breaksOnClose', () => {
  const base = { weekStart: 'monday' as const, partialKeepsStreak: false };

  it('flags a missed due day of a living streak', () => {
    const daily = habit({ type: 'daily' });
    const l = logs({ '2026-11-05': 'done', '2026-11-06': 'done' });
    expect(breaksOnClose(daily, l, '2026-11-07', base)).toBe(true);
  });

  it('a streak of zero, a logged day or an off day never needs a freeze', () => {
    const daily = habit({ type: 'daily' });
    expect(breaksOnClose(daily, logs({}), '2026-11-07', base)).toBe(false);
    expect(
      breaksOnClose(
        daily,
        logs({ '2026-11-06': 'done', '2026-11-07': 'done' }),
        '2026-11-07',
        base,
      ),
    ).toBe(false);
    const work = habit({ type: 'weekdays', days: [1, 2, 3, 4, 5] });
    expect(breaksOnClose(work, logs({ '2026-11-06': 'done' }), '2026-11-07', base)).toBe(false); // Saturday
  });

  it('a frozen log protects the day exactly once', () => {
    const daily = habit({ type: 'daily' });
    const l = logs({ '2026-11-06': 'done', '2026-11-07': 'frozen' });
    expect(breaksOnClose(daily, l, '2026-11-07', base)).toBe(false);
  });

  it('weekly targets are decided on the last day of the week only', () => {
    const twice = habit({ type: 'times_per_week', n: 2 });
    const l = logs({ '2026-10-27': 'done', '2026-10-29': 'done', '2026-11-03': 'done' });
    expect(breaksOnClose(twice, l, '2026-11-06', base)).toBe(false); // mid-week
    expect(breaksOnClose(twice, l, '2026-11-08', base)).toBe(true); // Sunday, 1 of 2
    const met = logs({
      '2026-10-27': 'done',
      '2026-10-29': 'done',
      '2026-11-03': 'done',
      '2026-11-05': 'done',
    });
    expect(breaksOnClose(twice, met, '2026-11-08', base)).toBe(false);
  });
});

describe('completesPeriod', () => {
  const base = { weekStart: 'monday' as const, partialKeepsStreak: false };

  it('is true only for the log that makes the day count', () => {
    const daily = habit({ type: 'daily' });
    const before = logs({});
    const after = logs({ '2026-11-07': 'done' });
    expect(completesPeriod(daily, before, after, '2026-11-07', base)).toBe(true);
    expect(completesPeriod(daily, after, after, '2026-11-07', base)).toBe(false);
  });

  it('for weekly targets: the log that reaches n, not the ones after it', () => {
    const twice = habit({ type: 'times_per_week', n: 2 });
    const one = logs({ '2026-11-09': 'done' });
    const two = logs({ '2026-11-09': 'done', '2026-11-10': 'done' });
    const three = logs({ '2026-11-09': 'done', '2026-11-10': 'done', '2026-11-11': 'done' });
    expect(completesPeriod(twice, one, two, '2026-11-10', base)).toBe(true);
    expect(completesPeriod(twice, two, three, '2026-11-11', base)).toBe(false);
  });
});

describe('completionRate', () => {
  const daily = habit({ type: 'daily' });
  const o = (today: string, extra: Partial<{ countFrozen: boolean }> = {}) => ({
    today,
    weekStart: 'monday' as const,
    partialKeepsStreak: false,
    ...extra,
  });

  it('is done / scheduled over the range, leaving an open today out', () => {
    const l = logs({ '2026-11-01': 'done', '2026-11-02': 'done', '2026-11-03': 'done' });
    const rate = completionRate(daily, l, '2026-11-01', '2026-11-07', o('2026-11-07'));
    expect(rate).toEqual({ done: 3, scheduled: 6, rate: 0.5 });
    const doneToday = logs({ '2026-11-07': 'done' });
    expect(completionRate(daily, doneToday, '2026-11-07', '2026-11-07', o('2026-11-07')).rate).toBe(
      1,
    );
  });

  it('skipped days drop out and frozen days count unless told otherwise', () => {
    const l = logs({ '2026-11-01': 'done', '2026-11-02': 'skipped', '2026-11-03': 'frozen' });
    expect(completionRate(daily, l, '2026-11-01', '2026-11-04', o('2026-11-05'))).toMatchObject({
      done: 2,
      scheduled: 3,
    });
    expect(
      completionRate(daily, l, '2026-11-01', '2026-11-04', o('2026-11-05', { countFrozen: false })),
    ).toMatchObject({ done: 1, scheduled: 3 });
  });

  it('has no rate when nothing was scheduled', () => {
    expect(completionRate(daily, logs({}), '2026-09-01', '2026-09-30', o('2026-11-07'))).toEqual({
      done: 0,
      scheduled: 0,
      rate: null,
    });
  });

  it('prorates times-per-week targets and does not punish the running week', () => {
    const twice = habit({ type: 'times_per_week', n: 2 });
    const l = logs({ '2026-11-02': 'done', '2026-11-04': 'done' });
    // Full week of 2 Nov: 2/2. The week of 9 Nov is still running and short: left out.
    expect(completionRate(twice, l, '2026-11-02', '2026-11-15', o('2026-11-10'))).toEqual({
      done: 2,
      scheduled: 2,
      rate: 1,
    });
  });
});

describe('weekdayRates', () => {
  it('splits completion by ISO weekday', () => {
    const daily = habit({ type: 'daily' });
    const l = logs({ '2026-11-02': 'done', '2026-11-09': 'done', '2026-11-03': 'done' });
    const rates = weekdayRates(daily, l, '2026-11-02', '2026-11-15', {
      today: '2026-11-15',
      weekStart: 'monday',
      partialKeepsStreak: false,
    });
    expect(rates).toHaveLength(7);
    expect(rates[0]).toMatchObject({ weekday: 1, done: 2, scheduled: 2, rate: 1 });
    expect(rates[1]).toMatchObject({ weekday: 2, done: 1, scheduled: 2, rate: 0.5 });
    expect(rates[6]).toMatchObject({ weekday: 7, done: 0, scheduled: 1 });
  });
});

describe('heatmap, series and cells', () => {
  const count = habit({ type: 'daily' }, { kind: 'count', targetValue: 8 });
  const l = logs({
    '2026-11-01': ['done', 8],
    '2026-11-02': ['partial', 4],
    '2026-11-03': 'frozen',
    '2026-11-04': 'skipped',
  });

  it('builds heat cells with the share of the target', () => {
    const cells = heatmapCells(count, l, '2026-11-01', '2026-11-05');
    expect(cells).toEqual([
      { date: '2026-11-01', status: 'done', share: 1 },
      { date: '2026-11-02', status: 'partial', share: 0.5 },
      { date: '2026-11-03', status: 'frozen', share: 0 },
    ]);
  });

  it('lists logged values for the value chart', () => {
    expect(valueSeries(l, '2026-11-01', '2026-11-05')).toEqual([
      { date: '2026-11-01', value: 8 },
      { date: '2026-11-02', value: 4 },
    ]);
  });

  it('maps a day to a grid cell state', () => {
    expect(cellState(l, '2026-11-01', true)).toBe('done');
    expect(cellState(l, '2026-11-02', true)).toBe('partial');
    expect(cellState(l, '2026-11-03', true)).toBe('frozen');
    expect(cellState(l, '2026-11-04', true)).toBe('skipped');
    expect(cellState(l, '2026-11-06', true)).toBe('empty');
    expect(cellState(l, '2026-11-06', false)).toBe('unscheduled');
  });

  it('totals counted logs', () => {
    expect(totalDone(count, l, false)).toBe(1);
    expect(totalDone(count, l, true)).toBe(2);
  });
});

describe('habit XP (docs/04-gamification.md §1.3)', () => {
  const rules = DEFAULT_XP_RULES;

  it('a boolean habit earns the base XP of its difficulty', () => {
    expect(
      computeHabitXp(
        { kind: 'boolean', difficulty: 'easy', targetValue: 1, value: 1, streakDays: 0 },
        rules,
      ).amount,
    ).toBe(10);
    expect(
      computeHabitXp(
        { kind: 'boolean', difficulty: 'hard', targetValue: 1, value: 1, streakDays: 0 },
        rules,
      ).amount,
    ).toBe(40);
  });

  it('count and duration habits scale with the share of the target, capped at 1', () => {
    const base = { kind: 'count', difficulty: 'medium', targetValue: 8, streakDays: 0 } as const;
    expect(computeHabitXp({ ...base, value: 4 }, rules).amount).toBe(10);
    expect(computeHabitXp({ ...base, value: 8 }, rules).amount).toBe(20);
    expect(computeHabitXp({ ...base, value: 30 }, rules).amount).toBe(20);
    expect(computeHabitXp({ ...base, value: 0 }, rules).amount).toBe(0);
  });

  it('the global streak multiplier applies (at most +15%)', () => {
    const input = { kind: 'boolean', difficulty: 'medium', targetValue: 1, value: 1 } as const;
    expect(computeHabitXp({ ...input, streakDays: 10 }, rules).amount).toBe(21); // 20 × 1.05
    expect(computeHabitXp({ ...input, streakDays: 99 }, rules).amount).toBe(23); // 20 × 1.15
  });

  it('streak milestones pay out once, exactly at 7 / 30 / 100 / 365', () => {
    expect(HABIT_STREAK_MILESTONES.map((m) => [m.at, m.xp])).toEqual([
      [7, 50],
      [30, 200],
      [100, 500],
      [365, 1500],
    ]);
    expect(streakMilestoneXp(7)).toBe(50);
    expect(streakMilestoneXp(8)).toBeNull();
    expect(streakMilestoneXp(365)).toBe(1500);
  });

  it('freeze tokens: one per 7 days globally (max 3), one per 14 per habit (max 2)', () => {
    expect(earnsFreeze(7, 7, 0, 3)).toBe(true);
    expect(earnsFreeze(14, 7, 2, 3)).toBe(true);
    expect(earnsFreeze(21, 7, 3, 3)).toBe(false);
    expect(earnsFreeze(8, 7, 0, 3)).toBe(false);
    expect(earnsFreeze(0, 7, 0, 3)).toBe(false);
    expect(earnsFreeze(14, 14, 1, 2)).toBe(true);
    expect(earnsFreeze(28, 14, 2, 2)).toBe(false);
  });
});

describe('global streak wouldBreak', () => {
  const active = activeDaysFromCounts({ '2026-11-05': 1, '2026-11-06': 2 });

  it('breaks when an inactive day follows a living run', () => {
    expect(wouldBreak(active, '2026-11-07')).toBe(true);
  });

  it('does not break on an active day or when there is nothing to lose', () => {
    expect(wouldBreak(active, '2026-11-06')).toBe(false);
    expect(wouldBreak(active, '2026-11-12')).toBe(false);
  });
});
