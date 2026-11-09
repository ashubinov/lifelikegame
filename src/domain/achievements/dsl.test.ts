import { describe, expect, it } from 'vitest';
import {
  MAX_CRITERIA_NODES,
  criteriaSchema,
  leavesOf,
  parseCriteria,
  safeParseCriteria,
  type Criteria,
} from './dsl';

const metric = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'metric',
  metric: 'tasks_completed',
  gte: 5,
  ...extra,
});

describe('achievement DSL', () => {
  it.each<[string, Record<string, unknown>]>([
    ['metric', metric()],
    ['metric with a filter and a window', metric({ filter: { goalId: 'g' }, window: { days: 7 } })],
    ['metric with a period window', metric({ window: { period: 'week' } })],
    ['streak (global)', { type: 'streak', scope: 'global', gte: 7 }],
    [
      'streak (any habit, current)',
      { type: 'streak', scope: 'any_habit', gte: 7, which: 'current' },
    ],
    ['streak (one habit)', { type: 'streak', scope: { habitId: 'h' }, gte: 3 }],
    ['level', { type: 'level', gte: 5 }],
    ['skill_level', { type: 'skill_level', skillId: 's', gte: 3 }],
    ['skill_mastered (skill)', { type: 'skill_mastered', skillId: 's' }],
    ['skill_mastered (tree, count)', { type: 'skill_mastered', treeId: 't', count: 3 }],
    ['skill_mastered (tree, all)', { type: 'skill_mastered', treeId: 't', count: 'all' }],
    ['goal_completed (any)', { type: 'goal_completed' }],
    [
      'goal_completed (filtered)',
      { type: 'goal_completed', filter: { size: 'epic', areaId: 'a' } },
    ],
    ['milestone_completed', { type: 'milestone_completed', milestoneId: 'm' }],
    ['all', { type: 'all', of: [metric(), { type: 'level', gte: 2 }] }],
    ['any', { type: 'any', of: [metric(), { type: 'level', gte: 2 }] }],
    ['manual', { type: 'manual' }],
    [
      'xp_in_window with its window',
      { type: 'metric', metric: 'xp_in_window', gte: 100, window: { days: 7 } },
    ],
  ])('accepts %s', (_name, value) => {
    expect(criteriaSchema.safeParse(value).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ['an unknown node type', { type: 'magic', gte: 1 }],
    ['an unknown metric', metric({ metric: 'bananas' })],
    ['a missing threshold', { type: 'metric', metric: 'tasks_completed' }],
    ['a negative threshold', metric({ gte: -1 })],
    ['an unknown key', metric({ extra: true })],
    ['a filter the metric does not understand', metric({ filter: { habitId: 'h' } })],
    ['an unknown filter key', metric({ filter: { colour: 'red' } })],
    [
      'a window on a lifetime metric',
      { type: 'metric', metric: 'comebacks', gte: 1, window: { days: 3 } },
    ],
    ['xp_in_window without a window', { type: 'metric', metric: 'xp_in_window', gte: 5 }],
    ['an empty window', metric({ window: {} })],
    ['both window kinds at once', metric({ window: { days: 3, period: 'week' } })],
    ['skill_mastered without a target', { type: 'skill_mastered' }],
    ['skill_mastered with both targets', { type: 'skill_mastered', skillId: 's', treeId: 't' }],
    ['skill_mastered with a skill and a count', { type: 'skill_mastered', skillId: 's', count: 2 }],
    ['an empty all group', { type: 'all', of: [] }],
    ['a streak scope that is not valid', { type: 'streak', scope: 'nobody', gte: 1 }],
    ['manual nested in a group', { type: 'all', of: [{ type: 'manual' }] }],
    ['a non-object', 'tasks_completed'],
    ['null', null],
  ])('rejects %s', (_name, value) => {
    expect(criteriaSchema.safeParse(value).success).toBe(false);
  });

  it('rejects nesting deeper than the limit', () => {
    let deep: unknown = metric();
    for (let i = 0; i < 6; i += 1) deep = { type: 'all', of: [deep] };
    expect(criteriaSchema.safeParse(deep).success).toBe(false);
  });

  it('rejects trees with too many nodes', () => {
    const wide = {
      type: 'all',
      of: Array.from({ length: 10 }, () => ({
        type: 'any',
        of: Array.from({ length: 10 }, () => metric()),
      })),
    };
    expect(MAX_CRITERIA_NODES).toBeLessThan(111);
    expect(criteriaSchema.safeParse(wide).success).toBe(false);
  });

  it('parses, and the safe variant returns null instead of throwing', () => {
    expect(parseCriteria({ type: 'level', gte: 3 })).toEqual({ type: 'level', gte: 3 });
    expect(() => parseCriteria({ type: 'level' })).toThrow();
    expect(safeParseCriteria({ type: 'level' })).toBeNull();
    expect(safeParseCriteria({ type: 'level', gte: 3 })).toEqual({ type: 'level', gte: 3 });
  });

  it('lists the leaves of nested groups', () => {
    const tree: Criteria = {
      type: 'all',
      of: [
        { type: 'level', gte: 1 },
        {
          type: 'any',
          of: [
            { type: 'level', gte: 2 },
            { type: 'level', gte: 3 },
          ],
        },
      ],
    };
    expect(leavesOf(tree).map((leaf) => (leaf.type === 'level' ? leaf.gte : 0))).toEqual([1, 2, 3]);
    expect(leavesOf({ type: 'manual' })).toEqual([{ type: 'manual' }]);
  });
});
