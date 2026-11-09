import { describe, expect, it } from 'vitest';
import { toCsv, csvFileName } from './csv';
import { buildKpis, completionRateOf, delta } from './kpi';
import { buildGoalLines, buildMood, buildRadar, pearson } from './others';
import { buildShares } from './shares';
import { buildHourMatrix, buildTasksView, plannedOf, weekdayOrder } from './tasks';
import {
  buildLevelProgress,
  buildXpHeatmap,
  buildXpStack,
  heatLevel,
  heatThresholds,
  xpGroupOf,
} from './xp';
import type { PeriodTotals, XpDayReasonRow } from './types';
import { XP_REASONS } from '../gamification/events';

describe('csv', () => {
  it('writes a BOM, CRLF and a semicolon with decimal commas for Russian Excel', () => {
    const text = toCsv(
      { name: 'x', header: ['date', 'value'], rows: [['2026-11-09', 0.5]] },
      'semicolon',
    );
    expect(text).toBe('﻿date;value\r\n2026-11-09;0,5\r\n');
  });

  it('uses comma and dot in the other mode', () => {
    const text = toCsv({ name: 'x', header: ['a', 'b'], rows: [[1.25, 'x']] }, 'comma');
    expect(text).toBe('﻿a,b\r\n1.25,x\r\n');
  });

  it('quotes cells with the separator, quotes or line breaks', () => {
    const table = { name: 'x', header: ['t'], rows: [['a;b'], ['say "hi"'], ['two\nlines']] };
    const text = toCsv(table, 'semicolon');
    expect(text).toContain('\r\n"a;b"\r\n');
    expect(text).toContain('\r\n"say ""hi"""\r\n');
    expect(text).toContain('\r\n"two\nlines"\r\n');
    // A comma only needs quoting when it is the separator.
    expect(toCsv({ name: 'x', header: ['t'], rows: [['a,b']] }, 'semicolon')).toContain(
      '\r\na,b\r\n',
    );
    expect(toCsv({ name: 'x', header: ['t'], rows: [['a,b']] }, 'comma')).toContain('"a,b"');
  });

  it('defuses spreadsheet formulas in text but keeps negative numbers', () => {
    const text = toCsv(
      {
        name: 'x',
        header: ['t', 'n'],
        rows: [
          ['=SUM(A1)', -5],
          ['+1', 0],
          ['@cmd', 1],
        ],
      },
      'comma',
    );
    expect(text).toContain("'=SUM(A1),-5");
    expect(text).toContain("'+1,0");
    expect(text).toContain("'@cmd,1");
  });

  it('writes empty cells for null, undefined and non-finite numbers', () => {
    const text = toCsv(
      { name: 'x', header: ['a', 'b', 'c'], rows: [[null, undefined, Number.NaN]] },
      'comma',
    );
    expect(text.endsWith('\r\n,,\r\n')).toBe(true);
  });

  it('rounds away float noise', () => {
    const text = toCsv({ name: 'x', header: ['n'], rows: [[0.1 + 0.2]] }, 'comma');
    expect(text).toContain('\r\n0.3\r\n');
  });

  it('builds a safe file name', () => {
    expect(
      csvFileName({ name: 'xp over/time', header: [], rows: [] }, '2026-10-11', '2026-11-09'),
    ).toBe('xp-over-time_2026-10-11_2026-11-09.csv');
  });
});

describe('kpi', () => {
  const totals = (patch: Partial<PeriodTotals> = {}): PeriodTotals => ({
    xp: 100,
    tasksDone: 10,
    planned: 20,
    activeDays: 5,
    focusMinutes: 90,
    goalsCompleted: 1,
    achievements: 2,
    ...patch,
  });

  it('computes a relative change and leaves it open when there was nothing before', () => {
    expect(delta(112, 100)).toEqual({ abs: 12, pct: 0.12 });
    expect(delta(5, 0)).toEqual({ abs: 5, pct: null });
    expect(delta(50, 100)).toEqual({ abs: -50, pct: -0.5 });
  });

  it('caps the completion rate at 100 % and treats an empty plan as 0', () => {
    expect(completionRateOf({ tasksDone: 12, planned: 10 })).toBe(1);
    expect(completionRateOf({ tasksDone: 0, planned: 0 })).toBe(0);
  });

  it('builds the eight tiles with deltas against the previous period', () => {
    const kpis = buildKpis(totals(), totals({ xp: 50, tasksDone: 5, planned: 10 }), 4);
    expect(kpis.map((kpi) => kpi.id)).toEqual([
      'xp',
      'tasks_done',
      'completion_rate',
      'active_days',
      'streak',
      'focus_hours',
      'goals_completed',
      'achievements',
    ]);
    expect(kpis[0]?.delta).toEqual({ abs: 50, pct: 1 });
    const rate = kpis[2];
    expect(rate?.value).toBe(0.5);
    expect(rate?.delta?.abs).toBeCloseTo(0);
    expect(kpis[4]).toMatchObject({ value: 4, previous: null, delta: null });
    expect(kpis[5]?.value).toBe(1.5);
  });

  it('has no deltas without a previous period', () => {
    const kpis = buildKpis(totals(), null, 0);
    expect(kpis.every((kpi) => kpi.delta === null)).toBe(true);
  });
});

describe('xp charts', () => {
  const rows: XpDayReasonRow[] = [
    { date: '2026-11-01', reason: 'task', total: 30 },
    { date: '2026-11-01', reason: 'subtask', total: 5 },
    { date: '2026-11-02', reason: 'habit', total: 10 },
    { date: '2026-11-02', reason: 'penalty_overdue', total: -4 },
    { date: '2026-11-03', reason: 'achievement', total: 50 },
  ];
  const range = { from: '2026-11-01', to: '2026-11-03' };

  it('puts every XP reason into a group', () => {
    for (const reason of XP_REASONS) expect(xpGroupOf(reason)).toBeTruthy();
    expect(xpGroupOf('streak_bonus')).toBe('habits');
    expect(xpGroupOf('skill_decay')).toBe('penalties');
  });

  it('stacks XP by group, keeps penalties negative and drops empty groups', () => {
    const stack = buildXpStack(rows, range, 'day', 'monday');
    expect(stack.keys).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
    const by = Object.fromEntries(stack.series.map((entry) => [entry.group, entry.values]));
    expect(by.tasks).toEqual([35, 0, 0]);
    expect(by.habits).toEqual([0, 10, 0]);
    expect(by.penalties).toEqual([0, -4, 0]);
    expect(by.goals).toBeUndefined();
    expect(stack.total).toBe(91);
    expect(stack.csv.rows[1]).toContain('2026-11-02');
  });

  it('draws the level line with only the thresholds the XP passes', () => {
    const curve = { base: 100, exponent: 1 };
    const view = buildLevelProgress(
      rows,
      range,
      500,
      curve,
      [
        { level: 6, date: '2026-11-03', totalXp: 591 },
        { level: 3, date: '2026-10-01', totalXp: 200 },
      ],
      'day',
      'monday',
    );
    expect(view.points.map((point) => point.total)).toEqual([535, 541, 591]);
    expect(
      view.thresholds.map((threshold) => threshold.xp).every((xp) => xp > 500 && xp <= 591),
    ).toBe(true);
    // Only the level-up inside the range is a marker.
    expect(view.markers.map((marker) => marker.level)).toEqual([6]);
  });

  it('turns the XP per day into heatmap cells, clamping negatives to 0', () => {
    const heat = buildXpHeatmap(rows, range);
    expect(heat.cells).toEqual([
      ['2026-11-01', 35],
      ['2026-11-02', 6],
      ['2026-11-03', 50],
    ]);
    expect(heat.max).toBe(50);
  });
});

describe('tasks charts', () => {
  it('plans = done + carried on + still open', () => {
    expect(plannedOf({ done: 3, open: 1, rolled: 2 })).toBe(6);
  });

  it('builds done/planned/rate per bucket with gaps where nothing was planned', () => {
    const view = buildTasksView(
      [
        { date: '2026-11-01', done: 3, open: 0, rolled: 1 },
        { date: '2026-11-03', done: 0, open: 2, rolled: 0 },
      ],
      { from: '2026-11-01', to: '2026-11-04' },
      'day',
      'monday',
    );
    expect(view.done).toEqual([3, 0, 0, 0]);
    expect(view.planned).toEqual([4, 0, 2, 0]);
    expect(view.rate).toEqual([0.75, null, 0, null]);
    expect(view.totalDone).toBe(3);
    expect(view.csv.rows[1]).toEqual(['2026-11-02', 0, 0, null]);
  });

  it('orders weekdays from the week start', () => {
    expect(weekdayOrder('monday')).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(weekdayOrder('sunday')).toEqual([7, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder('saturday')).toEqual([6, 7, 1, 2, 3, 4, 5]);
  });

  it('puts a task finished at 01:30 in the previous day and the last hour column', () => {
    const matrix = buildHourMatrix(
      [
        // 2026-11-10 01:30 UTC, logical date Monday 2026-11-09 (day starts at 04:00).
        { completedAt: '2026-11-10T01:30:00.000Z', completedDate: '2026-11-09' },
        { completedAt: '2026-11-09T09:15:00.000Z', completedDate: '2026-11-09' },
        { completedAt: '2026-11-09T09:45:00.000Z', completedDate: '2026-11-09' },
      ],
      4,
      'UTC',
      'monday',
    );
    expect(matrix.hours[0]).toBe(4);
    expect(matrix.hours[23]).toBe(3);
    expect(matrix.weekdays[0]).toBe(1);
    const at = (hour: number): number | undefined =>
      matrix.cells.find(([x, y]) => y === 0 && matrix.hours[x] === hour)?.[2];
    expect(at(9)).toBe(2);
    expect(at(1)).toBe(1);
    expect(matrix.max).toBe(2);
  });

  it('respects the time zone for the hour', () => {
    const matrix = buildHourMatrix(
      [{ completedAt: '2026-11-09T09:15:00.000Z', completedDate: '2026-11-09' }],
      4,
      'Europe/Moscow',
      'monday',
    );
    expect(matrix.cells.map(([x]) => matrix.hours[x])).toEqual([12]);
  });
});

describe('shares', () => {
  const names: Record<string, string> = {
    g1: 'Goal 1',
    g2: 'Goal 2',
    s1: 'Skill 1',
    s2: 'Skill 2',
    a1: 'Area',
  };
  const labels = { other: 'Other', none: 'No goal' };
  const name = (id: string): string => names[id] ?? id;
  const rows = [
    {
      goalId: 'g1',
      areaId: 'a1',
      minutes: 60,
      skills: [
        { id: 's1', weight: 3 },
        { id: 's2', weight: 1 },
      ],
    },
    { goalId: 'g2', areaId: 'a1', minutes: 30, skills: [] },
    { goalId: null, areaId: null, minutes: 10, skills: [] },
    { goalId: 'g1', areaId: 'a1', minutes: 0, skills: [] },
  ];

  it('groups by goal, largest first, with the unassigned time last', () => {
    const view = buildShares(rows, 'goal', name, labels);
    expect(view.items.map((item) => [item.name, item.minutes])).toEqual([
      ['Goal 1', 60],
      ['Goal 2', 30],
      ['No goal', 10],
    ]);
    expect(view.total).toBe(100);
  });

  it('groups by area', () => {
    const view = buildShares(rows, 'area', name, labels);
    expect(view.items[0]).toMatchObject({ name: 'Area', minutes: 90 });
  });

  it('splits a task between its skills by weight', () => {
    const view = buildShares(rows, 'skill', name, labels);
    expect(view.items.find((item) => item.id === 's1')?.minutes).toBe(45);
    expect(view.items.find((item) => item.id === 's2')?.minutes).toBe(15);
    // Tasks without skills stay visible.
    expect(view.items.find((item) => item.id === null)?.minutes).toBe(40);
  });

  it('merges the tail into one "other" entry', () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      goalId: `g${String(index)}`,
      areaId: null,
      minutes: 12 - index,
      skills: [],
    }));
    const view = buildShares(many, 'goal', name, labels, 3);
    expect(view.items).toHaveLength(4);
    expect(view.items[3]).toMatchObject({
      name: 'Other',
      minutes: 9 + 8 + 7 + 6 + 5 + 4 + 3 + 2 + 1,
    });
    expect(view.total).toBe(78);
  });
});

describe('radar, goals and mood', () => {
  it('keeps the strongest skills and ignores untouched ones', () => {
    const skills = Array.from({ length: 10 }, (_, index) => ({
      id: `s${String(index)}`,
      name: `Skill ${String(index)}`,
      level: index,
      maxLevel: 10,
      xp: index * 10,
    }));
    const view = buildRadar(skills);
    expect(view.skills).toHaveLength(8);
    expect(view.skills[0]?.id).toBe('s9');
    expect(view.skills.some((skill) => skill.id === 's0')).toBe(false);
    expect(view.max).toBe(10);
  });

  it('draws goal progress from snapshots plus today and leaves gaps as null', () => {
    const view = buildGoalLines(
      [
        { date: '2026-11-02', goals: { a: 0.1, b: 0.5 } },
        { date: '2026-11-04', goals: { a: 0.3 } },
        { date: '2026-10-01', goals: { a: 0.9 } }, // outside the range
      ],
      [
        { goalId: 'a', title: 'A', color: null, current: 0.4 },
        { goalId: 'c', title: 'C', color: null, current: 0.2 },
      ],
      { from: '2026-11-01', to: '2026-11-05' },
      '2026-11-05',
      'day',
      'monday',
    );
    const a = view.lines.find((line) => line.goalId === 'a');
    expect(a?.values).toEqual([null, 10, null, 30, 40]);
    // A goal with no snapshot still shows its live value on the last day.
    expect(view.lines.find((line) => line.goalId === 'c')?.values).toEqual([
      null,
      null,
      null,
      null,
      20,
    ]);
  });

  it('computes Pearson correlation only from enough pairs', () => {
    expect(pearson([1, 2, 3], [1, 2, 3])).toBeNull();
    expect(pearson([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])).toBeCloseTo(1);
    expect(pearson([1, 2, 3, 4, 5], [10, 8, 6, 4, 2])).toBeCloseTo(-1);
    expect(pearson([1, 1, 1, 1, 1], [1, 2, 3, 4, 5])).toBeNull();
  });

  it('joins reviews with tasks done and reports the correlation', () => {
    const range = { from: '2026-11-01', to: '2026-11-06' };
    const reviews = [1, 2, 3, 4, 5].map((mood, index) => ({
      date: `2026-11-0${String(index + 1)}`,
      mood,
      energy: null,
    }));
    const done = new Map(reviews.map((review, index) => [review.date, (index + 1) * 2]));
    const view = buildMood(reviews, done, range);
    expect(view.mood).toEqual([1, 2, 3, 4, 5, null]);
    expect(view.correlation).toBeCloseTo(1);
    // Days without a review are not exported.
    expect(view.csv.rows).toHaveLength(5);
  });
});

describe('heatmap shades', () => {
  it('splits the busy days into quartiles, so one outlier does not wash the rest out', () => {
    const values = [0, 0, 10, 12, 14, 20, 22, 30, 40, 5000];
    const thresholds = heatThresholds(values);
    expect(thresholds).toEqual([12, 20, 30]);
    expect(values.map((value) => heatLevel(value, thresholds))).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3, 4, 4,
    ]);
    // A "quarter of the maximum" would have been 1250: every ordinary day would be shade 1.
  });

  it('handles empty and tiny inputs', () => {
    expect(heatThresholds([])).toEqual([0, 0, 0]);
    expect(heatThresholds([0, 0])).toEqual([0, 0, 0]);
    expect(heatLevel(0, [0, 0, 0])).toBe(0);
    expect(heatLevel(5, heatThresholds([5]))).toBe(1);
    // Negative XP (a day of penalties) is not a busy day.
    expect(heatLevel(-3, heatThresholds([5, 6, 7]))).toBe(0);
  });
});
