import { describe, expect, it } from 'vitest';
import { operationSchema, type ProposalOperation } from './operations';
import {
  emptyWorld,
  isSafeNotePath,
  missingAreaNames,
  validateOperations,
  type ProposalWorld,
} from './validate';

const TODAY = '2026-11-09';

function ops(...raw: unknown[]): ProposalOperation[] {
  return raw.map((item) => operationSchema.parse(item));
}

function world(over: Partial<ProposalWorld> = {}): ProposalWorld {
  return {
    ...emptyWorld(TODAY),
    goals: new Set(['goal-1']),
    milestones: new Map([['ms-1', 'goal-1']]),
    tasks: new Map([
      ['task-open', 'todo'],
      ['task-done', 'done'],
    ]),
    trees: new Set(['tree-1']),
    skills: new Map([
      ['sk-a', 'tree-1'],
      ['sk-b', 'tree-1'],
    ]),
    skillEdges: [{ fromSkillId: 'sk-a', toSkillId: 'sk-b' }],
    areaNames: new Set(['career']),
    ...over,
  };
}

const check = (
  incoming: ProposalOperation[],
  prior: ProposalOperation[] = [],
  w = world(),
): string[] => validateOperations(prior, incoming, w);

describe('refs', () => {
  it('accepts temp ids defined earlier and real ids that exist', () => {
    expect(
      check(
        ops(
          { op: 'create_goal', tempId: '$g1', title: 'A' },
          { op: 'create_milestone', goalRef: '$g1', title: 'M' },
          { op: 'create_task', title: 'T', goalRef: 'goal-1', milestoneRef: 'ms-1' },
        ),
      ),
    ).toEqual([]);
  });

  it('names an undefined temp id so the model can fix it', () => {
    const problems = check(ops({ op: 'create_milestone', goalRef: '$g9', title: 'M' }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('goalRef $g9 is not defined');
  });

  it('accepts temp ids from the draft built by earlier tool calls', () => {
    const prior = ops({ op: 'create_goal', tempId: '$g1', title: 'A' });
    expect(check(ops({ op: 'create_milestone', goalRef: '$g1', title: 'M' }), prior)).toEqual([]);
  });

  it('rejects the wrong kind of ref and unknown real ids', () => {
    const problems = check(
      ops(
        { op: 'create_goal', tempId: '$g1', title: 'A' },
        { op: 'create_task', title: 'T', milestoneRef: '$g1' },
        { op: 'create_task', title: 'T2', goalRef: 'nope' },
      ),
    );
    expect(problems.some((p) => p.includes('is a goal, but a milestone is expected'))).toBe(true);
    expect(problems.some((p) => p.includes('"nope" is not the id of an existing goal'))).toBe(true);
  });

  it('rejects a duplicate temp id', () => {
    const problems = check(
      ops(
        { op: 'create_goal', tempId: '$g1', title: 'A' },
        { op: 'create_goal', tempId: '$g1', title: 'B' },
      ),
    );
    expect(problems[0]).toContain('already used');
  });

  it('requires a task milestone to belong to the task goal', () => {
    const w = world({ goals: new Set(['goal-1', 'goal-2']) });
    const problems = check(
      ops({ op: 'create_task', title: 'T', goalRef: 'goal-2', milestoneRef: 'ms-1' }),
      [],
      w,
    );
    expect(problems[0]).toContain('belongs to another goal');
  });
});

describe('dates', () => {
  it('rejects dates in the past for new items but lets overdue due dates be edited', () => {
    const problems = check(
      ops(
        { op: 'create_task', title: 'T', scheduledDate: '2026-11-01' },
        { op: 'create_goal', tempId: '$g1', title: 'G', targetDate: '2026-10-01' },
        { op: 'update_task', taskId: 'task-open', patch: { dueDate: '2026-11-01' } },
      ),
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('scheduledDate 2026-11-01 is in the past');
    expect(problems[1]).toContain('targetDate 2026-10-01 is in the past');
  });

  it('checks the order of start and target and the metric', () => {
    const problems = check(
      ops(
        {
          op: 'create_goal',
          tempId: '$g1',
          title: 'G',
          startDate: '2026-12-10',
          targetDate: '2026-12-01',
        },
        { op: 'create_goal', tempId: '$g2', title: 'H', progressMode: 'metric' },
      ),
    );
    expect(problems.some((p) => p.includes('startDate is after targetDate'))).toBe(true);
    expect(problems.some((p) => p.includes('needs a metric'))).toBe(true);
  });
});

describe('tasks', () => {
  it('does not touch finished tasks and never completes anything', () => {
    const problems = check(
      ops(
        { op: 'update_task', taskId: 'task-done', patch: { title: 'x' } },
        { op: 'set_task_status', taskId: 'task-done', status: 'cancelled' },
        { op: 'set_task_status', taskId: 'task-open', status: 'cancelled' },
      ),
    );
    expect(problems).toHaveLength(2);
    expect(() =>
      operationSchema.parse({ op: 'set_task_status', taskId: 'task-open', status: 'done' }),
    ).toThrow();
  });
});

describe('skill graph', () => {
  const tree = { op: 'create_skill_tree', tempId: '$tr', name: 'Rust' };
  const skill = (id: string) => ({ op: 'create_skill', tempId: id, treeRef: '$tr', name: id });

  it('accepts a branching DAG', () => {
    expect(
      check(
        ops(
          tree,
          skill('$a'),
          skill('$b'),
          skill('$c'),
          { op: 'create_skill_edge', fromRef: '$a', toRef: '$b' },
          { op: 'create_skill_edge', fromRef: '$a', toRef: '$c' },
        ),
      ),
    ).toEqual([]);
  });

  it('rejects cycles, self loops, duplicates and cross-tree edges', () => {
    const problems = check(
      ops(
        tree,
        skill('$a'),
        skill('$b'),
        { op: 'create_skill_edge', fromRef: '$a', toRef: '$b' },
        { op: 'create_skill_edge', fromRef: '$b', toRef: '$a' },
        { op: 'create_skill_edge', fromRef: '$a', toRef: '$a' },
        { op: 'create_skill_edge', fromRef: '$a', toRef: '$b' },
        { op: 'create_skill_edge', fromRef: '$a', toRef: 'sk-a' },
      ),
    );
    expect(problems.some((p) => p.includes('would create a cycle'))).toBe(true);
    expect(problems.some((p) => p.includes('its own prerequisite'))).toBe(true);
    expect(problems.some((p) => p.includes('already there'))).toBe(true);
    expect(problems.some((p) => p.includes('same tree'))).toBe(true);
  });

  it('sees cycles through edges that already exist in the data', () => {
    const problems = check(ops({ op: 'create_skill_edge', fromRef: 'sk-b', toRef: 'sk-a' }));
    expect(problems[0]).toContain('would create a cycle');
  });
});

describe('achievements', () => {
  it('validates the DSL and the ids inside it', () => {
    const ok = check(
      ops(
        { op: 'create_goal', tempId: '$g1', title: 'G' },
        {
          op: 'create_achievement',
          title: 'Done',
          rarity: 'epic',
          criteria: { type: 'goal_completed', goalId: '$g1' },
        },
      ),
    );
    expect(ok).toEqual([]);

    const problems = check(
      ops(
        {
          op: 'create_achievement',
          title: 'Bad',
          rarity: 'common',
          criteria: { type: 'metric', metric: 'nonsense', gte: 1 },
        },
        {
          op: 'create_achievement',
          title: 'Ghost',
          rarity: 'common',
          criteria: { type: 'goal_completed', goalId: '$zz' },
        },
        {
          op: 'create_achievement',
          title: 'Manual',
          rarity: 'common',
          criteria: { type: 'manual' },
        },
      ),
    );
    expect(problems.some((p) => p.includes('not valid DSL'))).toBe(true);
    expect(problems.some((p) => p.includes('criteria.goalId $zz is not defined'))).toBe(true);
    expect(problems.some((p) => p.includes('"manual" is not allowed'))).toBe(true);
  });
});

describe('notes, size and areas', () => {
  it('only allows relative markdown paths', () => {
    for (const path of ['Notes/Idea.md', 'Idea.md', 'Notes/Sub folder/Plan 1.md']) {
      expect(isSafeNotePath(path)).toBe(true);
    }
    for (const path of [
      '../x.md',
      '/abs.md',
      'C:/x.md',
      'Notes/.hidden/x.md',
      'Notes/x.txt',
      'a//b.md',
      'a/b<c>.md',
    ]) {
      expect(isSafeNotePath(path)).toBe(false);
    }
    expect(check(ops({ op: 'create_note', path: '../escape.md', content: 'x' }))[0]).toContain(
      'relative .md path',
    );
  });

  it('caps the proposal at 60 operations', () => {
    const many = Array.from({ length: 61 }, (_, i) => ({
      op: 'create_task',
      title: `Task ${String(i)}`,
    }));
    expect(check(ops(...many))[0]).toContain('at most 60 operations');
  });

  it('lists the areas that do not exist yet once each', () => {
    const list = ops(
      { op: 'create_goal', tempId: '$a', title: 'A', areaName: 'Career' },
      { op: 'create_goal', tempId: '$b', title: 'B', areaName: 'Music' },
      { op: 'create_goal', tempId: '$c', title: 'C', areaName: 'music' },
    );
    expect(missingAreaNames(list, new Set(['career']))).toEqual(['Music']);
  });
});
