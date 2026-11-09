import { describe, expect, it } from 'vitest';
import { buildHabitView, remainingHabitsToday } from './view';
import type { Habit, HabitLog } from './types';

const base: Habit = {
  id: 'h1',
  title: 'Run',
  description: null,
  kind: 'boolean',
  targetValue: 1,
  schedule: { type: 'daily' },
  difficulty: 'easy',
  goalId: null,
  skillId: null,
  reminderTime: null,
  color: null,
  icon: null,
  freezeTokens: 0,
  active: true,
  source: 'user',
  proposalId: null,
  sortOrder: 1,
  startDate: '2026-10-01',
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-01T10:00:00.000Z',
  archivedAt: null,
  deletedAt: null,
};

const log = (date: string, status: HabitLog['status'] = 'done', value = 1): HabitLog => ({
  id: `l-${date}`,
  habitId: 'h1',
  date,
  value,
  status,
  note: null,
  createdAt: '2026-11-01T10:00:00.000Z',
});

const logs = (...entries: HabitLog[]) => new Map(entries.map((entry) => [entry.date, entry]));
// 2026-11-09 is a Monday.
const options = { today: '2026-11-09', weekStart: 'monday' as const, partialKeepsStreak: false };

describe('buildHabitView', () => {
  it('derives the streak, the rate and "due today" from the logs', () => {
    const view = buildHabitView(base, logs(log('2026-11-07'), log('2026-11-08')), options);
    expect(view.streak.current).toBe(2);
    expect(view.dueToday).toBe(true);
    expect(view.doneToday).toBe(false);
    expect(view.todayLog).toBeUndefined();
    expect(view.rate30.scheduled).toBeGreaterThan(0);
  });

  it('a habit done today is still listed (so it can be unticked) and counts as done', () => {
    const view = buildHabitView(base, logs(log('2026-11-09')), options);
    expect(view.dueToday).toBe(true);
    expect(view.doneToday).toBe(true);
  });

  it('is not due on days the schedule skips, before the start, or when archived', () => {
    const weekdays = { ...base, schedule: { type: 'weekdays', days: [2, 3] } as Habit['schedule'] };
    expect(buildHabitView(weekdays, logs(), options).dueToday).toBe(false); // Monday
    expect(buildHabitView({ ...base, startDate: '2026-11-10' }, logs(), options).dueToday).toBe(
      false,
    );
    expect(
      buildHabitView({ ...base, archivedAt: '2026-11-08T10:00:00.000Z' }, logs(), options).dueToday,
    ).toBe(false);
  });

  it('a weekly target leaves the checklist once the week is covered, unless it was logged today', () => {
    const weekly = { ...base, schedule: { type: 'times_per_week', n: 2 } as Habit['schedule'] };
    const open = buildHabitView(weekly, logs(log('2026-11-09')), options);
    expect(open.week).toMatchObject({ done: 1, target: 2, met: false });
    expect(open.dueToday).toBe(true);

    const met = buildHabitView(weekly, logs(log('2026-11-09'), log('2026-11-10')), {
      ...options,
      today: '2026-11-11',
    });
    expect(met.week?.met).toBe(true);
    expect(met.dueToday).toBe(false);

    const metToday = buildHabitView(weekly, logs(log('2026-11-09'), log('2026-11-11')), {
      ...options,
      today: '2026-11-11',
    });
    expect(metToday.dueToday).toBe(true);
  });

  it('a partial counts for today only with the setting and half of the target', () => {
    const count = { ...base, kind: 'count' as const, targetValue: 8 };
    const partial = logs(log('2026-11-09', 'partial', 4));
    expect(buildHabitView(count, partial, options).doneToday).toBe(false);
    expect(buildHabitView(count, partial, { ...options, partialKeepsStreak: true }).doneToday).toBe(
      true,
    );
  });
});

describe('remainingHabitsToday', () => {
  it('counts due habits that are neither done nor skipped', () => {
    const due = buildHabitView(base, logs(), options);
    const done = buildHabitView({ ...base, id: 'h2' }, logs(log('2026-11-09')), options);
    const skipped = buildHabitView(
      { ...base, id: 'h3' },
      logs(log('2026-11-09', 'skipped', 0)),
      options,
    );
    const off = buildHabitView({ ...base, id: 'h4', startDate: '2026-12-01' }, logs(), options);
    expect(remainingHabitsToday([due, done, skipped, off])).toBe(1);
  });
});
