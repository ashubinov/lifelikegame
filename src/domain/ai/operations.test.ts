import { describe, expect, it } from 'vitest';
import type { Criteria } from '../achievements/dsl';
import {
  countOperations,
  criteriaRefs,
  dependentsOf,
  mapCriteriaRefs,
  operationSchema,
  parseOperation,
  planSelection,
  type ProposalOperation,
} from './operations';

function ops(...raw: unknown[]): ProposalOperation[] {
  return raw.map((item) => operationSchema.parse(item));
}

const GOAL = { op: 'create_goal', tempId: '$g1', title: 'Learn Rust' };
const MILESTONE = { op: 'create_milestone', tempId: '$m1', goalRef: '$g1', title: 'Ownership' };
const TASK = { op: 'create_task', title: 'Read chapter 4', goalRef: '$g1', milestoneRef: '$m1' };

describe('operationSchema', () => {
  it('accepts nulls the way models send them and coerces numbers', () => {
    const parsed = operationSchema.parse({
      op: 'create_task',
      title: 'Write a test',
      dueDate: null,
      estimateMinutes: '45',
    });
    expect(parsed).toMatchObject({ op: 'create_task', estimateMinutes: 45, dueDate: null });
  });

  it('rejects malformed temp ids, dates and unknown operations', () => {
    expect(() => operationSchema.parse({ ...GOAL, tempId: 'g1' })).toThrow();
    expect(() => operationSchema.parse({ ...TASK, scheduledDate: '2026-02-30' })).toThrow();
    expect(() => operationSchema.parse({ op: 'delete_everything' })).toThrow();
  });

  it('checks the achievement DSL in parseOperation', () => {
    const base = { op: 'create_achievement', title: 'Streak', rarity: 'rare', description: '' };
    expect(
      parseOperation({ ...base, criteria: { type: 'streak', scope: 'global', gte: 7 } }).ok,
    ).toBe(true);
    const bad = parseOperation({ ...base, criteria: { type: 'telepathy' } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('criteria');
  });
});

describe('dependents and selection', () => {
  const list = ops(
    GOAL,
    MILESTONE,
    TASK,
    { op: 'create_task', tempId: '$t2', title: 'Plan the week' },
    { op: 'create_task', title: 'Subtask', parentRef: '$t2' },
  );

  it('finds everything that needs a temp id, transitively', () => {
    expect(dependentsOf(list, 0)).toEqual([1, 2]);
    expect(dependentsOf(list, 3)).toEqual([4]);
    expect(dependentsOf(list, 4)).toEqual([]);
  });

  it('applies everything when everything is selected', () => {
    const plan = planSelection(list, new Set([0, 1, 2, 3, 4]));
    expect(plan.apply).toEqual([0, 1, 2, 3, 4]);
    expect(plan.skipped).toEqual([]);
    expect(plan.droppedRefs.size).toBe(0);
  });

  it('skips operations that need a left-out parent and drops optional links', () => {
    const plan = planSelection(list, new Set([1, 2, 3, 4]));
    // The milestone cannot exist without its goal; the task is kept but loses both links.
    expect(plan.skipped.map((s) => s.index)).toEqual([1]);
    expect(plan.apply).toEqual([2, 3, 4]);
    expect(plan.droppedRefs.get(2)).toEqual(['goalRef', 'milestoneRef']);
  });

  it('skips a subtask whose parent was not selected', () => {
    const plan = planSelection(list, new Set([4]));
    expect(plan.apply).toEqual([]);
    expect(plan.skipped.map((s) => s.index)).toEqual([4]);
  });
});

describe('countOperations', () => {
  it('counts per kind for the whole proposal or a selection', () => {
    const list = ops(
      GOAL,
      MILESTONE,
      TASK,
      { op: 'update_task', taskId: 'real-1', patch: { scheduledDate: '2026-12-01' } },
      { op: 'memory_update', add: ['Works until 18:00'] },
    );
    expect(countOperations(list)).toMatchObject({
      goals: 1,
      milestones: 1,
      tasks: 1,
      updates: 1,
      memory: 1,
    });
    expect(countOperations(list, new Set([0, 2])).milestones).toBe(0);
  });
});

describe('criteria refs', () => {
  const criteria: Criteria = {
    type: 'all',
    of: [
      { type: 'goal_completed', goalId: '$g1' },
      { type: 'skill_level', skillId: '$s1', gte: 3 },
      { type: 'streak', scope: { habitId: 'h-real' }, gte: 7 },
    ],
  };

  it('lists the ids a rule mentions', () => {
    expect(criteriaRefs(criteria).map((r) => [r.kind, r.value])).toEqual([
      ['goal', '$g1'],
      ['skill', '$s1'],
      ['habit', 'h-real'],
    ]);
  });

  it('rewrites temp ids to real ones', () => {
    const mapped = mapCriteriaRefs(criteria, (value) =>
      value.startsWith('$') ? `real-${value.slice(1)}` : value,
    );
    expect(JSON.stringify(mapped)).toContain('real-g1');
    expect(JSON.stringify(mapped)).toContain('real-s1');
    expect(JSON.stringify(mapped)).toContain('h-real');
  });
});
