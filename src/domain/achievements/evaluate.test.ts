import { describe, expect, it } from 'vitest';
import type { Criteria } from './dsl';
import {
  ALL_TRIGGER_EVENTS,
  collectRequirements,
  evaluate,
  requirementKey,
  requirementOf,
  triggersOf,
  type Measured,
  type Requirement,
} from './evaluate';

/** Builds a measurement map from `[requirement, measured]` pairs. */
function measure(...pairs: [Requirement, Measured][]): Map<string, Measured> {
  return new Map(pairs.map(([requirement, value]) => [requirementKey(requirement), value]));
}
const req = (criteria: Criteria): Requirement => {
  const [first] = collectRequirements(criteria);
  if (!first) throw new Error('no requirement');
  return first;
};

describe('evaluate — every node type', () => {
  it('metric: met at the threshold, progress current/gte', () => {
    const node: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 10 };
    expect(evaluate(node, measure([req(node), { current: 4 }]))).toEqual({
      met: false,
      progress: 0.4,
      current: 4,
      target: 10,
    });
    expect(evaluate(node, measure([req(node), { current: 10 }])).met).toBe(true);
    expect(evaluate(node, measure([req(node), { current: 99 }])).progress).toBe(1);
  });

  it('metric: a missing measurement counts as 0', () => {
    const node: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 3 };
    expect(evaluate(node, new Map())).toMatchObject({ met: false, progress: 0, current: 0 });
  });

  it('metric: filters and windows make different requirements', () => {
    const plain: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 5 };
    const filtered: Criteria = {
      type: 'metric',
      metric: 'tasks_completed',
      gte: 5,
      filter: { goalId: 'g1' },
    };
    const windowed: Criteria = {
      type: 'metric',
      metric: 'tasks_completed',
      gte: 5,
      window: { period: 'week' },
    };
    const keys = new Set([plain, filtered, windowed].map((n) => requirementKey(req(n))));
    expect(keys.size).toBe(3);
    const values = measure(
      [req(plain), { current: 9 }],
      [req(filtered), { current: 1 }],
      [req(windowed), { current: 5 }],
    );
    expect(evaluate(plain, values).met).toBe(true);
    expect(evaluate(filtered, values).met).toBe(false);
    expect(evaluate(windowed, values).met).toBe(true);
  });

  it('streak: global, any habit and one habit are separate requirements', () => {
    const global: Criteria = { type: 'streak', scope: 'global', gte: 7 };
    const any: Criteria = { type: 'streak', scope: 'any_habit', gte: 7, which: 'current' };
    const one: Criteria = { type: 'streak', scope: { habitId: 'h1' }, gte: 7 };
    const values = measure(
      [req(global), { current: 7 }],
      [req(any), { current: 3 }],
      [req(one), { current: 0 }],
    );
    expect(evaluate(global, values)).toMatchObject({ met: true, progress: 1 });
    expect(evaluate(any, values)).toMatchObject({ met: false, current: 3 });
    expect(evaluate(one, values).met).toBe(false);
    expect(requirementOf(global)).toMatchObject({ which: 'best' });
    expect(requirementOf(any)).toMatchObject({ which: 'current' });
  });

  it('level', () => {
    const node: Criteria = { type: 'level', gte: 5 };
    expect(evaluate(node, measure([req(node), { current: 4 }])).met).toBe(false);
    expect(evaluate(node, measure([req(node), { current: 5 }])).met).toBe(true);
  });

  it('skill_level', () => {
    const node: Criteria = { type: 'skill_level', skillId: 's', gte: 3 };
    expect(evaluate(node, measure([req(node), { current: 2 }]))).toMatchObject({
      met: false,
      current: 2,
      target: 3,
    });
    expect(evaluate(node, measure([req(node), { current: 3 }])).met).toBe(true);
  });

  it('skill_mastered: one skill, N skills of a tree, every skill of a tree', () => {
    const one: Criteria = { type: 'skill_mastered', skillId: 's' };
    expect(evaluate(one, measure([req(one), { current: 1, target: 1 }])).met).toBe(true);
    expect(evaluate(one, measure([req(one), { current: 0, target: 1 }])).met).toBe(false);

    const many: Criteria = { type: 'skill_mastered', treeId: 't', count: 3 };
    expect(evaluate(many, measure([req(many), { current: 2 }]))).toMatchObject({
      met: false,
      target: 3,
    });
    expect(evaluate(many, measure([req(many), { current: 3 }])).met).toBe(true);

    const all: Criteria = { type: 'skill_mastered', treeId: 't', count: 'all' };
    expect(evaluate(all, measure([req(all), { current: 4, target: 5 }]))).toMatchObject({
      met: false,
      progress: 0.8,
    });
    expect(evaluate(all, measure([req(all), { current: 5, target: 5 }])).met).toBe(true);
  });

  it('skill_mastered "all" of an empty tree is never met', () => {
    const all: Criteria = { type: 'skill_mastered', treeId: 't', count: 'all' };
    expect(evaluate(all, measure([req(all), { current: 0, target: 0 }]))).toMatchObject({
      met: false,
      progress: 0,
    });
  });

  it('goal_completed: any goal or a filtered one', () => {
    const node: Criteria = { type: 'goal_completed', filter: { size: 'epic' } };
    expect(evaluate(node, measure([req(node), { current: 0, target: 1 }])).met).toBe(false);
    expect(evaluate(node, measure([req(node), { current: 2, target: 1 }])).met).toBe(true);
    expect(requirementOf(node)).toMatchObject({ size: 'epic', goalId: null });
    expect(requirementOf({ type: 'goal_completed', goalId: 'g' })).toMatchObject({ goalId: 'g' });
  });

  it('milestone_completed', () => {
    const node: Criteria = { type: 'milestone_completed', milestoneId: 'm' };
    expect(evaluate(node, measure([req(node), { current: 1, target: 1 }])).met).toBe(true);
    expect(evaluate(node, new Map())).toMatchObject({ met: false, progress: 0, target: 1 });
  });

  it('all: every child must be met; progress is the average', () => {
    const a: Criteria = { type: 'level', gte: 10 };
    const b: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 4 };
    const node: Criteria = { type: 'all', of: [a, b] };
    const half = measure([req(a), { current: 5 }], [req(b), { current: 4 }]);
    expect(evaluate(node, half)).toMatchObject({
      met: false,
      progress: 0.75,
      current: 75,
      target: 100,
    });
    const done = measure([req(a), { current: 10 }], [req(b), { current: 4 }]);
    expect(evaluate(node, done)).toMatchObject({ met: true, progress: 1 });
  });

  it('any: one child is enough; progress is the maximum', () => {
    const a: Criteria = { type: 'level', gte: 10 };
    const b: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 4 };
    const node: Criteria = { type: 'any', of: [a, b] };
    expect(
      evaluate(node, measure([req(a), { current: 5 }], [req(b), { current: 1 }])),
    ).toMatchObject({ met: false, progress: 0.5 });
    expect(
      evaluate(node, measure([req(a), { current: 5 }], [req(b), { current: 4 }])),
    ).toMatchObject({ met: true, progress: 1 });
  });

  it('nested groups evaluate recursively', () => {
    const a: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 2 };
    const b: Criteria = { type: 'metric', metric: 'habit_logs_done', gte: 3 };
    const c: Criteria = { type: 'metric', metric: 'active_days', gte: 2 };
    const node: Criteria = { type: 'all', of: [{ type: 'any', of: [a, b] }, c] };
    const values = (tasks: number, habits: number, days: number) =>
      measure(
        [req(a), { current: tasks }],
        [req(b), { current: habits }],
        [req(c), { current: days }],
      );
    expect(evaluate(node, values(2, 0, 2)).met).toBe(true);
    expect(evaluate(node, values(0, 3, 2)).met).toBe(true);
    expect(evaluate(node, values(1, 0, 2)).met).toBe(false);
    expect(evaluate(node, values(2, 0, 1)).met).toBe(false);
  });

  it('manual: never met by measuring, no progress bar', () => {
    expect(evaluate({ type: 'manual' }, new Map())).toEqual({
      met: false,
      progress: null,
      current: null,
      target: null,
    });
  });

  it('a threshold of 0 is met by definition', () => {
    const node: Criteria = { type: 'metric', metric: 'tasks_completed', gte: 0 };
    expect(evaluate(node, new Map())).toMatchObject({ met: true, progress: 1 });
  });
});

describe('requirements and triggers', () => {
  it('deduplicates identical requirements and skips manual nodes', () => {
    const node: Criteria = {
      type: 'all',
      of: [
        { type: 'metric', metric: 'tasks_completed', gte: 5 },
        { type: 'metric', metric: 'tasks_completed', gte: 9 },
        { type: 'level', gte: 2 },
      ],
    };
    expect(collectRequirements(node)).toHaveLength(2);
    expect(collectRequirements({ type: 'manual' })).toEqual([]);
  });

  it('requirement keys do not depend on property order', () => {
    const a = requirementKey({
      kind: 'metric',
      metric: 'tasks_completed',
      filter: { goalId: 'g', tag: 'x' },
      window: null,
    });
    const b = requirementKey({
      kind: 'metric',
      metric: 'tasks_completed',
      window: null,
      filter: { tag: 'x', goalId: 'g' },
    });
    expect(a).toBe(b);
  });

  it('triggers follow the metrics a criteria reads', () => {
    expect([...triggersOf({ type: 'metric', metric: 'tasks_completed', gte: 1 })].sort()).toEqual([
      'task.completed',
      'task.uncompleted',
    ]);
    expect(triggersOf({ type: 'level', gte: 3 })).toEqual(new Set(['level.up']));
    expect(triggersOf({ type: 'manual' }).size).toBe(0);
    const group = triggersOf({
      type: 'any',
      of: [
        { type: 'level', gte: 3 },
        { type: 'milestone_completed', milestoneId: 'm' },
      ],
    });
    expect(group.has('level.up') && group.has('milestone.completed')).toBe(true);
    for (const event of group) expect(ALL_TRIGGER_EVENTS.has(event)).toBe(true);
  });

  it('every requirement kind declares triggers', () => {
    const nodes: Criteria[] = [
      { type: 'streak', scope: 'global', gte: 1 },
      { type: 'skill_level', skillId: 's', gte: 1 },
      { type: 'skill_mastered', skillId: 's' },
      { type: 'goal_completed' },
      { type: 'milestone_completed', milestoneId: 'm' },
      { type: 'metric', metric: 'xp_total', gte: 1 },
    ];
    for (const node of nodes) expect(triggersOf(node).size).toBeGreaterThan(0);
  });
});
