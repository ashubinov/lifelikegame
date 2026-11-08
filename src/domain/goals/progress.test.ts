import { describe, expect, it } from 'vitest';
import { DEFAULT_XP_RULES } from '../gamification/xp';
import {
  emptyTaskStats,
  manualProgress,
  metricProgress,
  milestonesProgress,
  NO_PROGRESS,
  ownProgress,
  rollupProgress,
  taskWeight,
  tasksProgress,
  type RollupNode,
} from './progress';
import { aggregateTaskStats, type TaskStatRow } from './view';

const BASE = DEFAULT_XP_RULES.difficultyBase;

describe('tasks mode', () => {
  it('weights tasks by their base XP, so a hard task counts more than a trivial one', () => {
    const rows: TaskStatRow[] = [
      { goalId: 'g', milestoneId: null, done: true, difficulty: 'hard', count: 1 }, // 40
      { goalId: 'g', milestoneId: null, done: false, difficulty: 'easy', count: 1 }, // 10
      { goalId: 'g', milestoneId: null, done: false, difficulty: 'trivial', count: 2 }, // 10
    ];
    const stats = aggregateTaskStats(rows, BASE).byGoal.get('g') ?? emptyTaskStats();
    expect(stats).toEqual({ done: 1, total: 4, weightDone: 40, weightTotal: 60 });
    expect(tasksProgress(stats)).toEqual({ value: 40 / 60, hasData: true });
  });

  it('has no data without tasks', () => {
    expect(tasksProgress(emptyTaskStats())).toEqual(NO_PROGRESS);
  });

  it('never gives a task a weight below 1 (a 0-XP difficulty still counts)', () => {
    expect(taskWeight('trivial', { ...BASE, trivial: 0 })).toBe(1);
    const stats = aggregateTaskStats(
      [{ goalId: 'g', milestoneId: null, done: true, difficulty: 'trivial', count: 2 }],
      { ...BASE, trivial: 0 },
    ).byGoal.get('g');
    expect(stats && tasksProgress(stats).value).toBe(1);
  });

  it('also sums tasks per milestone', () => {
    const { byMilestone } = aggregateTaskStats(
      [
        { goalId: 'g', milestoneId: 'm1', done: true, difficulty: 'easy', count: 1 },
        { goalId: 'g', milestoneId: 'm1', done: false, difficulty: 'easy', count: 3 },
        { goalId: 'g', milestoneId: null, done: false, difficulty: 'easy', count: 5 },
      ],
      BASE,
    );
    expect(byMilestone.get('m1')).toMatchObject({ done: 1, total: 4 });
    expect(byMilestone.size).toBe(1);
  });
});

describe('milestones mode', () => {
  it('is done milestones over all milestones', () => {
    expect(milestonesProgress(1, 4)).toEqual({ value: 0.25, hasData: true });
    expect(milestonesProgress(4, 4).value).toBe(1);
  });
  it('has no data without milestones', () => {
    expect(milestonesProgress(0, 0)).toEqual(NO_PROGRESS);
  });
});

describe('metric mode', () => {
  it('measures (current − start) / (target − start)', () => {
    expect(metricProgress(0, 100, 25)).toEqual({ value: 0.25, hasData: true });
    expect(metricProgress(10, 20, 15).value).toBe(0.5);
  });

  it('supports a decreasing target (weight loss: 90 → 80)', () => {
    expect(metricProgress(90, 80, 85).value).toBe(0.5);
    expect(metricProgress(90, 80, 80).value).toBe(1);
    expect(metricProgress(90, 80, 92).value).toBe(0); // moved the wrong way
    expect(metricProgress(90, 80, 70).value).toBe(1); // overshoot is clamped
  });

  it('clamps to 0..1 for an increasing target too', () => {
    expect(metricProgress(0, 100, -5).value).toBe(0);
    expect(metricProgress(0, 100, 250).value).toBe(1);
  });

  it('has no data when a value is missing or the range is empty', () => {
    expect(metricProgress(null, 100, 5)).toEqual(NO_PROGRESS);
    expect(metricProgress(0, null, 5)).toEqual(NO_PROGRESS);
    expect(metricProgress(0, 100, null)).toEqual(NO_PROGRESS);
    expect(metricProgress(50, 50, 50)).toEqual(NO_PROGRESS);
  });
});

describe('manual mode', () => {
  it('is the slider value, clamped, 0 when unset', () => {
    expect(manualProgress(0.4).value).toBe(0.4);
    expect(manualProgress(null)).toEqual({ value: 0, hasData: true });
    expect(manualProgress(7).value).toBe(1);
  });
});

describe('ownProgress picks the goal’s mode', () => {
  const tasks = { done: 1, total: 2, weightDone: 10, weightTotal: 20 };
  const milestones = { done: 3, total: 4 };
  const base = {
    progressMode: 'tasks' as const,
    metricStart: 0,
    metricTarget: 10,
    metricCurrent: 2,
    manualProgress: 0.9,
  };
  it.each([
    ['tasks', 0.5],
    ['milestones', 0.75],
    ['metric', 0.2],
    ['manual', 0.9],
  ] as const)('%s → %d', (progressMode, expected) => {
    expect(ownProgress({ goal: { ...base, progressMode }, tasks, milestones }).value).toBeCloseTo(
      expected,
    );
  });
});

describe('rollupProgress (sub-goals)', () => {
  const node = (id: string, patch: Partial<RollupNode> = {}): RollupNode => ({
    id,
    parentId: null,
    status: 'active',
    size: 'medium',
    includeSubgoals: false,
    own: { value: 0, hasData: false },
    ...patch,
  });

  it('keeps a goal’s own progress when include_subgoals is off', () => {
    const result = rollupProgress([
      node('p', { own: { value: 0.2, hasData: true } }),
      node('c', { parentId: 'p', own: { value: 1, hasData: true } }),
    ]);
    expect(result.get('p')).toBe(0.2);
  });

  it('averages the children weighted by size (small 1, large 2)', () => {
    const result = rollupProgress([
      node('p', { includeSubgoals: true }),
      node('a', { parentId: 'p', size: 'small', own: { value: 1, hasData: true } }),
      node('b', { parentId: 'p', size: 'large', own: { value: 0, hasData: true } }),
    ]);
    expect(result.get('p')).toBeCloseTo(1 / 3);
  });

  it('adds the parent’s own progress as a member when it has data of its own', () => {
    const result = rollupProgress([
      node('p', { includeSubgoals: true, size: 'medium', own: { value: 1, hasData: true } }),
      node('c', { parentId: 'p', size: 'medium', own: { value: 0, hasData: true } }),
    ]);
    expect(result.get('p')).toBe(0.5);
  });

  it('treats a completed child as 100% and ignores abandoned or archived ones', () => {
    const result = rollupProgress([
      node('p', { includeSubgoals: true }),
      node('done', { parentId: 'p', status: 'completed', own: { value: 0.1, hasData: true } }),
      node('open', { parentId: 'p', own: { value: 0, hasData: true } }),
      node('gone', { parentId: 'p', status: 'abandoned', own: { value: 0, hasData: true } }),
      node('old', { parentId: 'p', status: 'archived', own: { value: 0, hasData: true } }),
    ]);
    expect(result.get('p')).toBe(0.5);
    expect(result.get('done')).toBe(1);
  });

  it('falls back to own progress when every child is ineligible', () => {
    const result = rollupProgress([
      node('p', { includeSubgoals: true, own: { value: 0.3, hasData: true } }),
      node('gone', { parentId: 'p', status: 'abandoned' }),
    ]);
    expect(result.get('p')).toBe(0.3);
  });

  it('rolls up through several levels', () => {
    const result = rollupProgress([
      node('top', { includeSubgoals: true }),
      node('mid', { parentId: 'top', includeSubgoals: true }),
      node('leaf', { parentId: 'mid', own: { value: 0.8, hasData: true } }),
    ]);
    expect(result.get('mid')).toBeCloseTo(0.8);
    expect(result.get('top')).toBeCloseTo(0.8);
  });

  it('survives cycles and parents outside the set', () => {
    const result = rollupProgress([
      node('a', { parentId: 'b', includeSubgoals: true, own: { value: 0.5, hasData: true } }),
      node('b', { parentId: 'a', includeSubgoals: true, own: { value: 0.5, hasData: true } }),
      node('orphan', { parentId: 'missing', own: { value: 0.25, hasData: true } }),
    ]);
    expect(result.get('a')).toBeDefined();
    expect(result.get('b')).toBeDefined();
    expect(result.get('orphan')).toBe(0.25);
  });
});
