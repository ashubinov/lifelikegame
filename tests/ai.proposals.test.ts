import { beforeEach, describe, expect, it } from 'vitest';
import { operationSchema, type ProposalOperation } from '@/domain/ai/operations';
import { validateOperations } from '@/domain/ai/validate';
import { createProposalService, ProposalError, type NoteWriter } from '@/services/ai/applyProposal';
import { buildWorld } from '@/services/ai/world';
import { bigProposal } from './ai/bigProposal';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;
let notes: FakeNotes;

class FakeNotes implements NoteWriter {
  files = new Map<string, string>();
  trashed: string[] = [];
  create(relativePath: string, content: string) {
    const path = `LifeLikeGame/${relativePath}`;
    this.files.set(path, content);
    return Promise.resolve({ path, hash: content });
  }
  check(path: string, hash: string) {
    const content = this.files.get(path);
    if (content === undefined) return Promise.resolve('missing' as const);
    return Promise.resolve(content === hash ? ('unchanged' as const) : ('changed' as const));
  }
  trash(path: string) {
    this.trashed.push(path);
    this.files.delete(path);
    return Promise.resolve();
  }
}

function service() {
  return createProposalService({
    repos: h.repos,
    clock: h.clock,
    getSettings: () => h.settings,
    timeZone: 'UTC',
    bus: h.bus,
    notes,
  });
}

const ops = (raw: Record<string, unknown>[]): ProposalOperation[] =>
  raw.map((item) => operationSchema.parse(item));

async function propose(raw: Record<string, unknown>[], title = 'Test proposal') {
  return h.repos.ai.insertProposal({
    conversationId: null,
    title,
    summary: 'summary',
    operations: ops(raw),
  });
}

const count = (sql: string, ...params: unknown[]): number =>
  (h.t.raw.prepare(sql).get(...params) as { n: number }).n;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
  notes = new FakeNotes();
});

describe('the large proposal fixture', () => {
  it('is valid as a whole: refs resolve, the graph is acyclic and the DSL parses', async () => {
    const list = ops(bigProposal());
    expect(list).toHaveLength(55);
    const world = await buildWorld(h.repos, '2026-11-07', list);
    expect(validateOperations([], list, world)).toEqual([]);
  });

  it('applies in one transaction, tagging every row as AI with the proposal id', async () => {
    const proposal = await propose(bigProposal());
    const outcome = await service().apply(proposal.id);

    expect(outcome).toMatchObject({ applied: 55, skipped: 0, failed: 0 });
    expect(outcome.proposal.status).toBe('applied');

    const tagged = (table: string): number =>
      count(
        `SELECT COUNT(*) AS n FROM ${table} WHERE source = 'ai' AND proposal_id = ?`,
        proposal.id,
      );
    expect(tagged('goals')).toBe(1);
    expect(tagged('tasks')).toBe(15);
    expect(tagged('skill_trees')).toBe(1);
    expect(tagged('skills')).toBe(12);
    expect(tagged('achievements')).toBe(6);
    expect(count('SELECT COUNT(*) AS n FROM milestones')).toBe(5);
    expect(count('SELECT COUNT(*) AS n FROM skill_edges')).toBe(14);

    // Temp ids became real ids and links were resolved.
    const result = outcome.proposal.applyResult;
    const goalId = result?.idMap.$g1;
    expect(goalId).toBeTruthy();
    expect(count('SELECT COUNT(*) AS n FROM tasks WHERE goal_id = ?', goalId)).toBe(15);
    expect(count('SELECT COUNT(*) AS n FROM tasks WHERE milestone_id IS NOT NULL')).toBe(15);
    expect(count('SELECT COUNT(*) AS n FROM task_skills')).toBe(15);
    expect(
      count('SELECT COUNT(*) AS n FROM tasks WHERE parent_task_id = ?', result?.idMap.$t14),
    ).toBe(1);

    // The area was created and the goal sits in it.
    const area = h.t.raw.prepare("SELECT id FROM areas WHERE name = 'Learning'").get() as {
      id: string;
    };
    expect(count('SELECT COUNT(*) AS n FROM goals WHERE area_id = ?', area.id)).toBe(1);

    // Achievement criteria point at the REAL ids.
    const criteria = h.t.raw
      .prepare("SELECT criteria FROM achievements WHERE title = 'Rustacean'")
      .get() as { criteria: string };
    expect(JSON.parse(criteria.criteria)).toEqual({ type: 'goal_completed', goalId });
    // An unknown icon fell back to a default.
    expect(count("SELECT COUNT(*) AS n FROM skills WHERE icon = 'not-a-real-icon'")).toBe(0);

    // Layout tiers follow the edges: a skill behind a chain sits deeper than a root.
    const tiers = new Map(
      (
        h.t.raw.prepare('SELECT name, tier FROM skills').all() as { name: string; tier: number }[]
      ).map((row) => [row.name, row.tier]),
    );
    expect(tiers.get('Syntax')).toBe(0);
    expect(tiers.get('Testing')).toBeGreaterThan(tiers.get('Tokio') ?? 99);

    // Announced after the commit.
    expect(h.eventsOf('goal.created')).toHaveLength(1);
    expect(h.eventsOf('task.created')).toHaveLength(15);
    expect(h.eventsOf('ai.proposal_applied')[0]).toMatchObject({ proposalId: proposal.id });
    expect(h.eventsOf('skills.changed').length).toBeGreaterThan(0);
  });

  it('counts as a proposal applied for the achievement metric', async () => {
    const proposal = await propose([{ op: 'create_task', title: 'One task' }]);
    await service().apply(proposal.id);
    expect(await h.repos.facts.appliedProposals()).toHaveLength(1);
  });
});

describe('selecting what to apply', () => {
  it('skips what needs a left-out parent and drops optional links', async () => {
    const proposal = await propose(bigProposal());
    const list = proposal.operations;
    // Everything except the goal (index 1) and the tree (index 7).
    const goalIndex = list.findIndex((op) => op.op === 'create_goal');
    const treeIndex = list.findIndex((op) => op.op === 'create_skill_tree');
    const selected = list
      .map((_, index) => index)
      .filter((index) => index !== goalIndex && index !== treeIndex);
    const outcome = await service().apply(proposal.id, selected);

    expect(outcome.proposal.status).toBe('partially_applied');
    expect(count('SELECT COUNT(*) AS n FROM goals')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM milestones')).toBe(0); // they need their goal
    expect(count('SELECT COUNT(*) AS n FROM skills')).toBe(0); // they need their tree
    // Tasks are kept, without goal, milestone or skill links.
    expect(count('SELECT COUNT(*) AS n FROM tasks')).toBe(15);
    expect(count('SELECT COUNT(*) AS n FROM tasks WHERE goal_id IS NOT NULL')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM task_skills')).toBe(0);
    // Achievements that need the goal or the tree are skipped; the streak and level ones stay.
    expect(count('SELECT COUNT(*) AS n FROM achievements WHERE source = ?', 'ai')).toBe(2);
    const skipped = outcome.proposal.applyResult?.ops.filter((op) => op.status === 'skipped') ?? [];
    expect(skipped.some((op) => op.error?.includes('not applied'))).toBe(true);
  });

  it('refuses an empty selection', async () => {
    const proposal = await propose([{ op: 'create_task', title: 'A' }]);
    await expect(service().apply(proposal.id, [])).rejects.toMatchObject({
      code: 'nothing_selected',
    });
  });

  it('cannot be applied twice', async () => {
    const proposal = await propose([{ op: 'create_task', title: 'A' }]);
    await service().apply(proposal.id);
    await expect(service().apply(proposal.id)).rejects.toMatchObject({ code: 'bad_status' });
    expect(count('SELECT COUNT(*) AS n FROM tasks')).toBe(1);
  });
});

describe('a database lock while applying', () => {
  const lock = () => new Error('error returned from database: (code: 5) database is locked');

  it('tries once more and applies when the lock was a one-off', async () => {
    const proposal = await propose([{ op: 'create_task', title: 'A' }]);
    const original = h.repos.inTx.bind(h.repos);
    let attempts = 0;
    h.repos.inTx = (fn) => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(lock()) : original(fn);
    };
    const outcome = await service().apply(proposal.id);
    h.repos.inTx = original;
    expect(attempts).toBe(2);
    expect(outcome).toBeDefined();
    expect((await h.repos.ai.getProposal(proposal.id))?.status).toBe('applied');
    expect(count('SELECT COUNT(*) AS n FROM tasks')).toBe(1);
  });

  it('gives up after the second lock and leaves the proposal pending', async () => {
    const proposal = await propose([{ op: 'create_task', title: 'A' }]);
    const original = h.repos.inTx.bind(h.repos);
    let attempts = 0;
    h.repos.inTx = () => {
      attempts += 1;
      return Promise.reject(lock());
    };
    await expect(service().apply(proposal.id)).rejects.toMatchObject({ code: 'apply_failed' });
    h.repos.inTx = original;
    expect(attempts).toBe(2);
    expect(count('SELECT COUNT(*) AS n FROM tasks')).toBe(0);
    expect((await h.repos.ai.getProposal(proposal.id))?.status).toBe('pending');
  });

  it('does not retry other failures', async () => {
    const proposal = await propose([{ op: 'create_task', title: 'A' }]);
    const original = h.repos.inTx.bind(h.repos);
    let attempts = 0;
    h.repos.inTx = () => {
      attempts += 1;
      return Promise.reject(new Error('disk on fire'));
    };
    await expect(service().apply(proposal.id)).rejects.toMatchObject({ code: 'apply_failed' });
    h.repos.inTx = original;
    expect(attempts).toBe(1);
  });
});

describe('atomicity and re-validation', () => {
  it('rolls everything back when one operation fails', async () => {
    const proposal = await propose(bigProposal());
    const original = h.repos.inTx.bind(h.repos);
    let inserts = 0;
    h.repos.inTx = (fn) =>
      original((r) =>
        fn({
          ...r,
          tasks: {
            ...r.tasks,
            insert: async (input) => {
              inserts += 1;
              if (inserts === 5) throw new Error('disk on fire');
              return r.tasks.insert(input);
            },
          },
        }),
      );
    await expect(service().apply(proposal.id)).rejects.toBeInstanceOf(ProposalError);
    h.repos.inTx = original;

    for (const table of [
      'goals',
      'milestones',
      'tasks',
      'skill_trees',
      'skills',
      'skill_edges',
      'achievements',
    ]) {
      expect(count(`SELECT COUNT(*) AS n FROM ${table}`), table).toBe(0);
    }
    expect(count("SELECT COUNT(*) AS n FROM areas WHERE name = 'Learning'")).toBe(0);
    expect((await h.repos.ai.getProposal(proposal.id))?.status).toBe('pending');
  });

  it('re-validates against the current data: a deleted real goal skips only what needs it', async () => {
    const goal = await h.goals.createGoal({ title: 'Existing' });
    const task = await h.service.createTask({ title: 'Existing task' });
    const proposal = await propose([
      { op: 'create_task', title: 'Linked to existing', goalRef: goal.id },
      { op: 'create_task', title: 'Unrelated' },
      { op: 'update_task', taskId: task.id, patch: { title: 'Renamed by AI' } },
    ]);
    await h.goals.deleteGoal(goal.id);

    const outcome = await service().apply(proposal.id);
    expect(outcome.proposal.status).toBe('partially_applied');
    expect(outcome.skipped).toBe(1);
    expect(outcome.proposal.applyResult?.ops[0]?.error).toContain('existing goal');
    expect((await h.repos.tasks.get(task.id))?.title).toBe('Renamed by AI');
  });

  it('still accepts dates that were in the future when it was proposed', async () => {
    const proposal = await propose([
      { op: 'create_task', title: 'Soon', scheduledDate: '2026-11-08' },
    ]);
    h.clock.advanceDays(5);
    const outcome = await service().apply(proposal.id);
    expect(outcome.applied).toBe(1);
  });
});

describe('editing and rejecting', () => {
  it('edits one operation and re-validates it', async () => {
    const proposal = await propose([
      { op: 'create_task', title: 'Draft', scheduledDate: '2026-11-09' },
    ]);
    const edited = await service().editOperation(proposal.id, 0, {
      op: 'create_task',
      title: 'Final title',
      scheduledDate: '2026-11-10',
    });
    expect(edited.operations[0]).toMatchObject({
      title: 'Final title',
      scheduledDate: '2026-11-10',
    });
    await expect(
      service().editOperation(proposal.id, 0, {
        op: 'create_task',
        title: 'Bad',
        milestoneRef: 'nope',
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await expect(
      service().editOperation(proposal.id, 0, { op: 'create_task' }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  it('rejects and expires', async () => {
    const a = await propose([{ op: 'create_task', title: 'A' }]);
    await service().reject(a.id);
    expect((await h.repos.ai.getProposal(a.id))?.status).toBe('rejected');
    await expect(service().apply(a.id)).rejects.toMatchObject({ code: 'bad_status' });

    const b = await propose([{ op: 'create_task', title: 'B' }]);
    h.clock.advanceDays(8);
    expect(await service().expireStale()).toBe(1);
    expect((await h.repos.ai.getProposal(b.id))?.status).toBe('expired');
    // An expired proposal can still be applied after re-validation.
    expect((await service().apply(b.id)).applied).toBe(1);
  });
});

describe('reverting', () => {
  it('removes everything the proposal created when nothing was touched', async () => {
    const proposal = await propose(bigProposal());
    await service().apply(proposal.id);
    const preview = await service().previewRevert(proposal.id);
    expect(preview.modified).toEqual([]);
    expect(preview.untouched.length).toBeGreaterThan(40);

    await service().revert(proposal.id);
    expect((await h.repos.ai.getProposal(proposal.id))?.status).toBe('reverted');
    expect(count('SELECT COUNT(*) AS n FROM goals WHERE deleted_at IS NULL')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM milestones WHERE deleted_at IS NULL')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM skills WHERE deleted_at IS NULL')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM skill_trees WHERE deleted_at IS NULL')).toBe(0);
    expect(
      count('SELECT COUNT(*) AS n FROM achievements WHERE source = ? AND deleted_at IS NULL', 'ai'),
    ).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM areas WHERE name = 'Learning'")).toBe(0);
    expect(h.eventsOf('ai.proposal_reverted')).toHaveLength(1);
    await expect(service().revert(proposal.id)).rejects.toMatchObject({ code: 'bad_status' });
  });

  it('lists what the user changed and only removes it on confirmation, taking XP back', async () => {
    const proposal = await propose([
      { op: 'create_task', title: 'Keep me?', difficulty: 'medium' },
      { op: 'create_task', title: 'Untouched' },
    ]);
    const outcome = await service().apply(proposal.id);
    const doneId = outcome.proposal.applyResult?.ops[0]?.entityId ?? '';
    await h.service.completeTask(doneId);
    expect(await h.repos.xp.totalProfileXp()).toBeGreaterThan(0);

    const preview = await service().previewRevert(proposal.id);
    expect(preview.modified.map((item) => item.label)).toEqual(['Keep me?']);
    expect(preview.untouched.map((item) => item.label)).toEqual(['Untouched']);

    await service().revert(proposal.id);
    expect((await h.repos.tasks.get(doneId))?.deletedAt).toBeNull(); // kept, the user had finished it
    expect(count('SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL')).toBe(1);
    expect(await h.repos.xp.totalProfileXp()).toBeGreaterThan(0);

    const again = await propose([{ op: 'create_task', title: 'Done and reverted' }]);
    const second = await service().apply(again.id);
    const secondId = second.proposal.applyResult?.ops[0]?.entityId ?? '';
    await h.service.completeTask(secondId);
    const before = await h.repos.xp.totalProfileXp();
    await service().revert(again.id, { includeModified: true });
    expect((await h.repos.tasks.get(secondId))?.deletedAt).not.toBeNull();
    expect(await h.repos.xp.totalProfileXp()).toBeLessThan(before);
  });

  it('puts updated and cancelled tasks back', async () => {
    const task = await h.service.createTask({
      title: 'Original',
      scheduledDate: '2026-11-08',
      difficulty: 'easy',
    });
    const other = await h.service.createTask({ title: 'To cancel' });
    const proposal = await propose([
      {
        op: 'update_task',
        taskId: task.id,
        patch: { title: 'Changed', scheduledDate: '2026-11-12', difficulty: 'hard' },
      },
      { op: 'set_task_status', taskId: other.id, status: 'cancelled' },
    ]);
    await service().apply(proposal.id);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      title: 'Changed',
      scheduledDate: '2026-11-12',
      difficulty: 'hard',
    });
    expect((await h.repos.tasks.get(other.id))?.status).toBe('cancelled');

    await service().revert(proposal.id);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      title: 'Original',
      scheduledDate: '2026-11-08',
      difficulty: 'easy',
    });
    expect((await h.repos.tasks.get(other.id))?.status).toBe('todo');
  });

  it('forgets only the facts the proposal added', async () => {
    await h.repos.ai.setMemory('Works until 18:00');
    const proposal = await propose([
      { op: 'memory_update', add: ['Learns Rust'], remove: ['Works until 18:00'] },
    ]);
    await service().apply(proposal.id);
    expect(await h.repos.ai.getMemory()).toBe('Learns Rust');
    await h.repos.ai.setMemory('Learns Rust\nLikes mornings'); // the user adds a fact meanwhile
    await service().revert(proposal.id);
    expect((await h.repos.ai.getMemory()).split('\n').sort()).toEqual([
      'Likes mornings',
      'Works until 18:00',
    ]);
  });

  it('writes notes after the commit and trashes them on revert only if untouched', async () => {
    const proposal = await propose([
      { op: 'create_note', path: 'Notes/Plan.md', content: '# Plan' },
      { op: 'create_note', path: 'Notes/Ideas.md', content: '# Ideas' },
    ]);
    const outcome = await service().apply(proposal.id);
    expect(outcome.applied).toBe(2);
    expect([...notes.files.keys()].sort()).toEqual([
      'LifeLikeGame/Notes/Ideas.md',
      'LifeLikeGame/Notes/Plan.md',
    ]);

    notes.files.set('LifeLikeGame/Notes/Plan.md', '# Plan\nedited by the user');
    const preview = await service().previewRevert(proposal.id);
    expect(preview.modified.map((item) => item.entityId)).toEqual(['LifeLikeGame/Notes/Plan.md']);
    await service().revert(proposal.id);
    expect(notes.trashed).toEqual(['LifeLikeGame/Notes/Ideas.md']);
  });

  it('reports a failed note without losing the rest', async () => {
    notes.create = () => Promise.reject(new Error('vault is read-only'));
    const proposal = await propose([
      { op: 'create_task', title: 'Fine' },
      { op: 'create_note', path: 'Notes/X.md', content: 'x' },
    ]);
    const outcome = await service().apply(proposal.id);
    expect(outcome).toMatchObject({ applied: 1, failed: 1 });
    expect(outcome.proposal.status).toBe('partially_applied');
    expect(outcome.proposal.applyResult?.ops[1]?.error).toContain('read-only');
  });
});
