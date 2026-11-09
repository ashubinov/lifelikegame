import { describe, expect, it } from 'vitest';
import {
  PERFECT_DAY_MIN_TASKS,
  calculateMetric,
  countComebacks,
  timeOfDayFlags,
  windowRange,
} from './calculate';
import { METRIC_NAMES } from './metrics';
import {
  emptySnapshot,
  type ActivitySnapshot,
  type MetricContext,
  type TaskFact,
} from './snapshot';

const ctx: MetricContext = { today: '2026-11-11', weekStart: 'monday' }; // a Wednesday

function task(overrides: Partial<TaskFact> = {}): TaskFact {
  return {
    date: '2026-11-11',
    onTime: false,
    difficulty: 'easy',
    early: false,
    late: false,
    goalId: null,
    areaId: null,
    skillIds: [],
    treeIds: [],
    tags: [],
    ...overrides,
  };
}
const snap = (patch: Partial<ActivitySnapshot>): ActivitySnapshot => ({
  ...emptySnapshot(),
  ...patch,
});
const calc = (
  metric: (typeof METRIC_NAMES)[number],
  snapshot: ActivitySnapshot,
  filter?: Parameters<typeof calculateMetric>[1],
  window?: Parameters<typeof calculateMetric>[2],
): number => calculateMetric(metric, filter, window, snapshot, ctx);

describe('windows', () => {
  it('rolling days include today', () => {
    expect(windowRange({ days: 7 }, ctx)).toEqual({ from: '2026-11-05', to: '2026-11-11' });
  });
  it('periods cover the current day, week and month', () => {
    expect(windowRange({ period: 'day' }, ctx)).toEqual({ from: '2026-11-11', to: '2026-11-11' });
    expect(windowRange({ period: 'week' }, ctx)).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(windowRange({ period: 'month' }, ctx)).toEqual({ from: '2026-11-01', to: '2026-11-31' });
    expect(windowRange(undefined, ctx)).toBeNull();
  });
  it('the week starts where the setting says', () => {
    expect(windowRange({ period: 'week' }, { ...ctx, weekStart: 'sunday' })).toEqual({
      from: '2026-11-08',
      to: '2026-11-14',
    });
  });
});

describe('task metrics', () => {
  const tasks = [
    task({
      date: '2026-11-11',
      onTime: true,
      difficulty: 'hard',
      early: true,
      goalId: 'g1',
      areaId: 'a1',
      skillIds: ['s1'],
      treeIds: ['t1'],
      tags: ['work'],
    }),
    task({ date: '2026-11-10', difficulty: 'epic', late: true }),
    task({ date: '2026-10-01', onTime: true, difficulty: 'trivial' }),
  ];
  const s = snap({ tasks });

  it('counts, on time, hard+, early and late', () => {
    expect(calc('tasks_completed', s)).toBe(3);
    expect(calc('tasks_completed_on_time', s)).toBe(2);
    expect(calc('tasks_completed_hard_plus', s)).toBe(2);
    expect(calc('early_tasks', s)).toBe(1);
    expect(calc('late_tasks', s)).toBe(1);
  });
  it('applies windows', () => {
    expect(calc('tasks_completed', s, undefined, { period: 'week' })).toBe(2);
    expect(calc('tasks_completed', s, undefined, { days: 1 })).toBe(1);
    expect(calc('tasks_completed', s, undefined, { period: 'month' })).toBe(2);
  });
  it('applies every task filter', () => {
    expect(calc('tasks_completed', s, { goalId: 'g1' })).toBe(1);
    expect(calc('tasks_completed', s, { areaId: 'a1' })).toBe(1);
    expect(calc('tasks_completed', s, { skillId: 's1' })).toBe(1);
    expect(calc('tasks_completed', s, { treeId: 't1' })).toBe(1);
    expect(calc('tasks_completed', s, { tag: 'WORK' })).toBe(1);
    expect(calc('tasks_completed', s, { difficulty: 'epic' })).toBe(1);
    expect(calc('tasks_completed', s, { goalId: 'g1', difficulty: 'epic' })).toBe(0);
  });
});

describe('other metrics', () => {
  it('habit_logs_done with a habit filter and a window', () => {
    const s = snap({
      habitLogs: [
        { habitId: 'a', date: '2026-11-11' },
        { habitId: 'a', date: '2026-10-30' },
        { habitId: 'b', date: '2026-11-11' },
      ],
    });
    expect(calc('habit_logs_done', s)).toBe(3);
    expect(calc('habit_logs_done', s, { habitId: 'a' })).toBe(2);
    expect(calc('habit_logs_done', s, { habitId: 'a' }, { days: 7 })).toBe(1);
  });

  it('focus, notes, reviews and AI', () => {
    const s = snap({
      focus: [
        { date: '2026-11-11', minutes: 25, completed: true },
        { date: '2026-11-10', minutes: 10, completed: false },
      ],
      notes: [
        { date: '2026-11-11', words: 120 },
        { date: '2026-10-01', words: 30 },
      ],
      reviews: [
        { date: '2026-11-09', type: 'weekly' },
        { date: '2026-11-11', type: 'daily' },
      ],
      aiProposals: [{ date: '2026-11-11' }, { date: '2026-10-11' }],
    });
    expect(calc('focus_minutes', s)).toBe(35);
    expect(calc('focus_sessions_completed', s)).toBe(1);
    expect(calc('notes_created', s)).toBe(2);
    expect(calc('note_words_written', s)).toBe(150);
    expect(calc('note_words_written', s, undefined, { period: 'month' })).toBe(120);
    expect(calc('reviews_done', s)).toBe(2);
    expect(calc('reviews_done', s, { type: 'weekly' })).toBe(1);
    expect(calc('ai_proposals_applied', s)).toBe(2);
    expect(calc('ai_proposals_applied', s, undefined, { days: 40 })).toBe(2);
  });

  it('goals and milestones, filtered', () => {
    const s = snap({
      goals: [
        { id: 'g1', date: '2026-11-11', areaId: 'a', size: 'epic' },
        { id: 'g2', date: '2026-09-01', areaId: 'b', size: 'small' },
      ],
      milestones: [
        { id: 'm1', goalId: 'g1', date: '2026-11-11' },
        { id: 'm2', goalId: 'g2', date: '2026-09-01' },
      ],
    });
    expect(calc('goals_completed', s)).toBe(2);
    expect(calc('goals_completed', s, { areaId: 'a' })).toBe(1);
    expect(calc('goals_completed', s, undefined, { period: 'month' })).toBe(1);
    expect(calc('milestones_completed', s)).toBe(2);
    expect(calc('milestones_completed', s, { goalId: 'g2' })).toBe(1);
  });

  it('xp totals never go below zero and respect the window', () => {
    const s = snap({
      xp: [
        { date: '2026-11-11', amount: 40 },
        { date: '2026-11-01', amount: 100 },
      ],
    });
    expect(calc('xp_total', s)).toBe(140);
    expect(calc('xp_in_window', s, undefined, { days: 3 })).toBe(40);
    expect(
      calc('xp_in_window', snap({ xp: [{ date: '2026-11-11', amount: -5 }] }), undefined, {
        days: 3,
      }),
    ).toBe(0);
    expect(calc('xp_total', snap({ xp: [{ date: '2026-11-11', amount: -5 }] }))).toBe(0);
  });

  it('active_days counts days in the window', () => {
    const s = snap({ activeDays: new Set(['2026-11-11', '2026-11-10', '2026-10-01']) });
    expect(calc('active_days', s)).toBe(3);
    expect(calc('active_days', s, undefined, { days: 7 })).toBe(2);
  });

  it('perfect_days needs at least three planned tasks, all done', () => {
    expect(PERFECT_DAY_MIN_TASKS).toBe(3);
    const s = snap({
      plannedDays: [
        { date: '2026-11-11', total: 3, done: 3 },
        { date: '2026-11-10', total: 2, done: 2 },
        { date: '2026-11-09', total: 4, done: 3 },
        { date: '2026-10-01', total: 5, done: 5 },
      ],
    });
    expect(calc('perfect_days', s)).toBe(2);
    expect(calc('perfect_days', s, undefined, { period: 'week' })).toBe(1);
  });

  it('skill metrics: levels, mastered skills and fully mastered trees', () => {
    const s = snap({
      skills: [
        { id: 'a', treeId: 't1', level: 10, mastered: true },
        { id: 'b', treeId: 't1', level: 10, mastered: true },
        { id: 'c', treeId: 't2', level: 4, mastered: false },
        { id: 'd', treeId: 't2', level: 10, mastered: true },
      ],
    });
    expect(calc('skills_leveled', s)).toBe(34);
    expect(calc('skills_leveled', s, { skillId: 'c' })).toBe(4);
    expect(calc('skills_leveled', s, { treeId: 't1' })).toBe(20);
    expect(calc('skills_mastered', s)).toBe(3);
    expect(calc('skills_mastered', s, { treeId: 't2' })).toBe(1);
    expect(calc('trees_completed', s)).toBe(1);
    expect(calc('trees_completed', snap({}))).toBe(0);
  });

  it('every metric in the registry has a calculator that returns a number', () => {
    for (const metric of METRIC_NAMES) {
      expect(Number.isFinite(calc(metric, emptySnapshot()))).toBe(true);
    }
  });
});

describe('comebacks', () => {
  const run = (from: string, days: number): string[] =>
    Array.from({ length: days }, (_, i) => {
      const d = new Date(`${from}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      return d.toISOString().slice(0, 10);
    });

  it('counts a run of 3+ after a broken streak of 7+', () => {
    expect(countComebacks(new Set([...run('2026-10-01', 7), ...run('2026-10-15', 3)]))).toBe(1);
  });
  it('needs the earlier streak to be at least 7 and the new one at least 3', () => {
    expect(countComebacks(new Set([...run('2026-10-01', 6), ...run('2026-10-15', 3)]))).toBe(0);
    expect(countComebacks(new Set([...run('2026-10-01', 7), ...run('2026-10-15', 2)]))).toBe(0);
  });
  it('is zero for one unbroken run and for no data', () => {
    expect(countComebacks(new Set(run('2026-10-01', 20)))).toBe(0);
    expect(countComebacks(new Set())).toBe(0);
  });
});

describe('timeOfDayFlags', () => {
  it('early is from the day start until 09:00; late is from 23:00 until the day start', () => {
    expect(timeOfDayFlags(8, 4)).toEqual({ early: true, late: false });
    expect(timeOfDayFlags(3, 4)).toEqual({ early: false, late: true });
    expect(timeOfDayFlags(23, 4)).toEqual({ early: false, late: true });
    expect(timeOfDayFlags(12, 4)).toEqual({ early: false, late: false });
    expect(timeOfDayFlags(9, 4)).toEqual({ early: false, late: false });
  });
});
