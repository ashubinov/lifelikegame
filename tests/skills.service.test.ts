import { beforeEach, describe, expect, it } from 'vitest';
import { skillXpForLevel } from '@/domain/skills/levels';
import { loadSkillsSnapshot } from '@/features/skills/load';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

const curve = { base: 50, growth: 1.3 };
const snapshot = () => loadSkillsSnapshot(h.repos, curve);
const xpOf = async (skillId: string): Promise<number> =>
  (await h.repos.skills.xpTotals()).get(skillId) ?? 0;

async function tree(name = 'Rust') {
  const created = await h.skills.createTree({ name });
  const a = await h.skills.createSkill(created.id, { name: 'Syntax' });
  const b = await h.skills.createSkill(created.id, { name: 'Ownership' });
  return { tree: created, a, b };
}

describe('trees, skills and prerequisites', () => {
  it('creates a tree with skills, keeps manual order, and soft-deletes with undo', async () => {
    const { tree: t, a } = await tree();
    expect((await h.repos.skills.listTrees()).map((x) => x.name)).toEqual(['Rust']);
    expect((await h.repos.skills.listSkills(t.id)).map((x) => x.name)).toEqual([
      'Syntax',
      'Ownership',
    ]);
    expect(a).toMatchObject({ maxLevel: 10, source: 'user', posX: null });

    await h.skills.deleteTree(t.id);
    expect(await h.repos.skills.listTrees()).toEqual([]);
    expect(await h.repos.skills.listSkills()).toEqual([]);
    await h.undo.undo();
    expect(await h.repos.skills.listSkills(t.id)).toHaveLength(2);
  });

  it('rejects a loop, a self edge, a duplicate and an edge between trees', async () => {
    const { tree: t, a, b } = await tree();
    const c = await h.skills.createSkill(t.id, { name: 'Traits' });
    await h.skills.addEdge(a.id, b.id, 2);
    await h.skills.addEdge(b.id, c.id, 1);

    await expect(h.skills.addEdge(c.id, a.id)).rejects.toMatchObject({ code: 'cycle' });
    await expect(h.skills.addEdge(a.id, a.id)).rejects.toMatchObject({ code: 'self' });
    await expect(h.skills.addEdge(a.id, b.id)).rejects.toMatchObject({ code: 'duplicate' });
    expect(await h.repos.skills.listEdges(t.id)).toHaveLength(2);

    const other = await h.skills.createTree({ name: 'Go' });
    const x = await h.skills.createSkill(other.id, { name: 'Goroutines' });
    await expect(h.skills.addEdge(a.id, x.id)).rejects.toMatchObject({ code: 'cross_tree' });
  });

  it('the repository itself refuses a loop (invariant 1 holds for any caller)', async () => {
    const { a, b } = await tree();
    await h.repos.skills.insertEdge(a.id, b.id, 1);
    await expect(h.repos.skills.insertEdge(b.id, a.id, 1)).rejects.toMatchObject({
      code: 'cycle',
    });
  });

  it('keeps tiers in step with the edges and clamps the required level to the max level', async () => {
    const { tree: t, a, b } = await tree();
    const c = await h.skills.createSkill(
      t.id,
      { name: 'Async' },
      { prerequisite: { fromSkillId: b.id } },
    );
    await h.skills.addEdge(a.id, b.id, 99);
    const skills = await h.repos.skills.listSkills(t.id);
    const tier = (id: string) => skills.find((s) => s.id === id)?.tier;
    expect([tier(a.id), tier(b.id), tier(c.id)]).toEqual([0, 1, 2]);
    expect(
      (await h.repos.skills.listEdges(t.id)).find((e) => e.fromSkillId === a.id)?.requiredLevel,
    ).toBe(10);

    await h.skills.updateSkill(a.id, { maxLevel: 4 });
    expect(
      (await h.repos.skills.listEdges(t.id)).find((e) => e.fromSkillId === a.id)?.requiredLevel,
    ).toBe(4);
    await h.undo.undo();
    expect(
      (await h.repos.skills.listEdges(t.id)).find((e) => e.fromSkillId === a.id)?.requiredLevel,
    ).toBe(10);
  });

  it('a deleted skill drops out of the graph and comes back with undo', async () => {
    const { tree: t, a, b } = await tree();
    await h.skills.addEdge(a.id, b.id, 1);
    await h.skills.deleteSkill(a.id);
    expect(await h.repos.skills.listEdges(t.id)).toEqual([]);
    expect((await snapshot()).statuses.get(b.id)?.state).toBe('available');
    await h.undo.undo();
    expect(await h.repos.skills.listEdges(t.id)).toHaveLength(1);
    expect((await snapshot()).statuses.get(b.id)?.state).toBe('locked');
  });

  it('stores dragged positions with undo and resets the layout', async () => {
    const { tree: t, a, b } = await tree();
    await h.skills.moveSkills([{ id: a.id, x: 10, y: 20 }]);
    await h.skills.moveSkills([{ id: b.id, x: 30, y: 40 }]);
    expect((await h.repos.skills.getSkill(a.id))?.posX).toBe(10);
    await h.undo.undo();
    expect((await h.repos.skills.getSkill(b.id))?.posX).toBeNull();
    await h.undo.redo();
    await h.skills.resetLayout(t.id);
    expect((await h.repos.skills.getSkill(a.id))?.posX).toBeNull();
    expect((await h.repos.skills.getSkill(b.id))?.posY).toBeNull();
    await h.undo.undo();
    expect((await h.repos.skills.getSkill(b.id))?.posY).toBe(40);
  });

  it('edits skills (resources get stable ids) and trees, with undo', async () => {
    const { tree: t, a } = await tree();
    await h.skills.updateSkill(a.id, {
      description: 'what mastery looks like',
      resources: [{ title: 'The Book', kind: 'book', done: false }],
    });
    const saved = await h.repos.skills.getSkill(a.id);
    expect(saved?.resources[0]?.id).toBeTruthy();
    expect(saved?.description).toBe('what mastery looks like');
    await h.skills.updateTree(t.id, { name: 'Rust Backend' });
    expect((await h.repos.skills.getTree(t.id))?.name).toBe('Rust Backend');
    await h.undo.undo();
    expect((await h.repos.skills.getTree(t.id))?.name).toBe('Rust');
  });

  it('creates a valid tree from every template', async () => {
    const { SKILL_TEMPLATES } = await import('@/domain/skills/templates');
    for (const template of SKILL_TEMPLATES) {
      const created = await h.skills.createTreeFromTemplate(template.id, {
        treeName: template.id,
        skillName: (key) => `${template.id}:${key}`,
      });
      const skills = await h.repos.skills.listSkills(created.id);
      const edges = await h.repos.skills.listEdges(created.id);
      expect(skills).toHaveLength(template.skills.length);
      expect(edges).toHaveLength(template.edges.length);
      expect(created.icon).toBe(template.icon);
    }
    await expect(
      h.skills.createTreeFromTemplate('nope', { treeName: 'x', skillName: (k) => k }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('skill XP shares (docs/04-gamification.md §1.2)', () => {
  it('splits a task’s XP by weight on top of the profile XP, and takes it all back on un-check', async () => {
    const { a, b } = await tree();
    const task = await h.service.createTask({
      title: 'Read chapter',
      difficulty: 'hard', // 40 XP
      skills: [
        { skillId: a.id, weight: 3 },
        { skillId: b.id, weight: 1 },
      ],
    });
    const done = await h.service.completeTask(task.id);
    expect(done.xp).toBe(40);
    expect(await h.repos.xp.totalProfileXp()).toBe(40); // the shares are NOT subtracted
    expect(await xpOf(a.id)).toBe(30);
    expect(await xpOf(b.id)).toBe(10);

    const events = await h.repos.xp.listForSource('task', task.id);
    const shares = events.filter((e) => e.skillId !== null);
    expect(shares.every((e) => !e.countsForProfile && e.reason === 'task')).toBe(true);
    expect(events.filter((e) => e.skillId === null)).toHaveLength(1);

    await h.service.uncompleteTask(task.id);
    expect(await xpOf(a.id)).toBe(0);
    expect(await xpOf(b.id)).toBe(0);
    expect(await h.repos.xp.totalProfileXp()).toBe(0);

    // Re-checking creates new events, no duplicates.
    await h.service.completeTask(task.id);
    expect(await xpOf(a.id)).toBe(30);
    const live = (await h.repos.xp.listForSource('task', task.id)).filter((e) => !e.revertedAt);
    expect(live).toHaveLength(3);
  });

  it('banks XP in a locked skill and counts it at once when the prerequisite is reached', async () => {
    const { tree: t, a, b } = await tree();
    await h.skills.addEdge(a.id, b.id, 1);

    const feedB = await h.service.createTask({
      title: 'Ownership drill',
      difficulty: 'epic', // 80 XP → level 1 (50) with 30 left
      skills: [{ skillId: b.id }],
    });
    await h.service.completeTask(feedB.id);
    let snap = await snapshot();
    let status = snap.statuses.get(b.id);
    expect(status).toMatchObject({ state: 'locked', bankedXp: 80, effectiveLevel: 0 });
    expect(snap.trees[0]?.stats.progress).toBe(0);

    const feedA = await h.service.createTask({
      title: 'Syntax drill',
      difficulty: 'medium', // 20 XP is not enough for level 1 (50)
      skills: [{ skillId: a.id }],
    });
    await h.service.completeTask(feedA.id);
    expect((await snapshot()).statuses.get(b.id)?.state).toBe('locked');

    const more = await h.service.createTask({
      title: 'More syntax',
      difficulty: 'epic',
      skills: [{ skillId: a.id }],
    });
    await h.service.completeTask(more.id);
    snap = await snapshot();
    status = snap.statuses.get(b.id);
    expect(status?.state).toBe('in_progress');
    expect(status?.effectiveLevel).toBe(1); // the banked 80 XP counts immediately
    expect(snap.trees[0]?.stats.progress).toBeGreaterThan(0);
    expect(t.id).toBe(snap.trees[0]?.tree.id);

    expect(h.eventsOf('skill.unlocked').map((e) => e.skillId)).toEqual([b.id]);
    expect(h.eventsOf('skill.level_up').some((e) => e.skillId === a.id && e.to === 1)).toBe(true);
  });

  it('announces mastery once and keeps the overflow', async () => {
    const created = await h.skills.createTree({ name: 'Mini' });
    const s = await h.skills.createSkill(created.id, { name: 'Tiny', maxLevel: 1 });
    const t1 = await h.service.createTask({
      title: 'a',
      difficulty: 'epic',
      skills: [{ skillId: s.id }],
    });
    await h.service.completeTask(t1.id); // 80 XP ≥ 50 → mastered, 30 overflow
    expect(h.eventsOf('skill.mastered')).toEqual([expect.objectContaining({ skillId: s.id })]);
    const status = (await snapshot()).statuses.get(s.id);
    expect(status).toMatchObject({ state: 'mastered' });
    expect(status?.info.overflow).toBe(30);

    const t2 = await h.service.createTask({
      title: 'b',
      difficulty: 'hard',
      skills: [{ skillId: s.id }],
    });
    await h.service.completeTask(t2.id);
    expect(h.eventsOf('skill.mastered')).toHaveLength(1);
    expect((await snapshot()).statuses.get(s.id)?.info.overflow).toBe(70);
  });

  it('a subtask without skills of its own feeds its parent’s skills', async () => {
    const { a } = await tree();
    const parent = await h.service.createTask({ title: 'Parent', skills: [{ skillId: a.id }] });
    const sub = await h.service.createTask({ title: 'Sub', parentTaskId: parent.id });
    await h.service.completeTask(sub.id); // trivial = 5 XP
    expect(await xpOf(a.id)).toBe(5);
  });

  it('does not feed a deleted skill, and a restored one counts its old XP again', async () => {
    const { a } = await tree();
    const task = await h.service.createTask({
      title: 'x',
      difficulty: 'hard',
      skills: [{ skillId: a.id }],
    });
    await h.service.completeTask(task.id);
    await h.skills.deleteSkill(a.id);
    const second = await h.service.createTask({ title: 'y', difficulty: 'hard' });
    await h.repos.skills.setTaskSkills(second.id, [{ skillId: a.id, weight: 1 }]);
    await h.service.completeTask(second.id);
    expect((await h.repos.skills.taskSkills([second.id])).get(second.id)).toBeUndefined();
    await h.undo.undo(); // the last undoable action: the skill deletion
    expect(await xpOf(a.id)).toBe(40);
  });

  it('feeds the skill from a habit log, with the streak bonus, and reverts on clear', async () => {
    const { a } = await tree();
    const habit = await h.habits.createHabit({
      title: 'Practise',
      difficulty: 'medium', // 20 XP
      skillId: a.id,
      startDate: '2026-11-01',
    });
    await h.habits.logHabit(habit.id, '2026-11-07');
    expect(await xpOf(a.id)).toBe(20);
    await h.habits.clearLog(habit.id, '2026-11-07');
    expect(await xpOf(a.id)).toBe(0);

    // A 7-day run: the +50 bonus is shared with the skill as well.
    for (const day of ['01', '02', '03', '04', '05', '06', '07']) {
      await h.habits.logHabit(habit.id, `2026-11-${day}`);
    }
    const bonus = (
      await h.repos.xp.listForSource(
        'habit_log',
        (await h.repos.habits.getLog(habit.id, '2026-11-07'))?.id ?? '',
      )
    ).filter((e) => e.skillId === a.id && e.reason === 'streak_bonus' && !e.revertedAt);
    expect(bonus).toHaveLength(1);
    expect(bonus[0]?.amount).toBe(50);
  });

  it('rejects a habit or task for a missing skill, and a locked one under strict locks', async () => {
    const { a, b } = await tree();
    await expect(
      h.service.createTask({ title: 'x', skills: [{ skillId: 'missing' }] }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await h.skills.addEdge(a.id, b.id, 1);

    // Off by default: a locked skill may be linked (its XP is banked).
    await expect(
      h.service.createTask({ title: 'ok', skills: [{ skillId: b.id }] }),
    ).resolves.toBeDefined();

    h.configure({ 'skills.strict_locks': true });
    await expect(
      h.service.createTask({ title: 'no', skills: [{ skillId: b.id }] }),
    ).rejects.toMatchObject({ code: 'skill_locked' });
    await expect(h.habits.createHabit({ title: 'no', skillId: b.id })).rejects.toMatchObject({
      code: 'skill_locked',
    });
    await expect(
      h.service.createTask({ title: 'fine', skills: [{ skillId: a.id }] }),
    ).resolves.toBeDefined();
  });
});

describe('links to tasks and goals', () => {
  it('replaces a task’s skills and undoes it', async () => {
    const { a, b } = await tree();
    const task = await h.service.createTask({ title: 'T' });
    await h.skills.setTaskSkills(task.id, [{ skillId: a.id, weight: 2 }, { skillId: b.id }]);
    expect((await h.repos.skills.taskSkills([task.id])).get(task.id)).toEqual([
      { skillId: a.id, weight: 2 },
      { skillId: b.id, weight: 1 },
    ]);
    await h.skills.setTaskSkills(task.id, []);
    await h.undo.undo();
    expect((await h.repos.skills.taskSkills([task.id])).get(task.id)).toHaveLength(2);
    await h.undo.undo();
    expect((await h.repos.skills.taskSkills([task.id])).get(task.id)).toBeUndefined();
  });

  it('links a goal to skills', async () => {
    const { a, b } = await tree();
    const goal = await h.goals.createGoal({ title: 'Learn Rust' });
    await h.skills.setGoalSkills(goal.id, [a.id, b.id]);
    expect(await h.repos.skills.goalSkillIds(goal.id)).toEqual([a.id, b.id]);
    expect((await snapshot()).goalsBySkill.get(a.id)).toEqual([goal.id]);
    await h.undo.undo();
    expect(await h.repos.skills.goalSkillIds(goal.id)).toEqual([]);
    await expect(h.skills.setGoalSkills('nope', [a.id])).rejects.toMatchObject({
      code: 'goal_not_found',
    });
  });
});

describe('learning resources', () => {
  async function withResource() {
    const { a } = await tree();
    await h.skills.updateSkill(a.id, {
      resources: [{ title: 'Rust Book', kind: 'book', done: false }],
    });
    const resource = (await h.repos.skills.getSkill(a.id))?.resources[0];
    if (!resource?.id) throw new Error('resource id missing');
    return { a, resourceId: resource.id };
  }

  it('pays skills.resource_xp once to the profile and the skill, and takes it back', async () => {
    const { a, resourceId } = await withResource();
    const result = await h.skills.setResourceDone(a.id, resourceId, true);
    expect(result).toEqual({ changed: true, done: true, xp: 10 });
    expect(await h.repos.xp.totalProfileXp()).toBe(10);
    expect(await xpOf(a.id)).toBe(10);
    // Ticking again is a no-op, not a second payment.
    expect((await h.skills.setResourceDone(a.id, resourceId, true)).changed).toBe(false);
    expect(await xpOf(a.id)).toBe(10);

    await h.skills.setResourceDone(a.id, resourceId, false);
    expect(await xpOf(a.id)).toBe(0);
    expect(await h.repos.xp.totalProfileXp()).toBe(0);
    await h.undo.undo(); // un-tick undone → ticked again
    expect(await xpOf(a.id)).toBe(10);
  });

  it('pays nothing when the reward is switched off', async () => {
    h.configure({ 'skills.resource_xp': 0 });
    const { a, resourceId } = await withResource();
    expect((await h.skills.setResourceDone(a.id, resourceId, true)).xp).toBe(0);
    expect((await h.repos.skills.getSkill(a.id))?.resources[0]?.done).toBe(true);
    expect(await xpOf(a.id)).toBe(0);
  });
});

describe('snapshot', () => {
  it('summarises trees: stats, recommendations, XP-derived levels', async () => {
    const { tree: t, a, b } = await tree();
    await h.skills.addEdge(a.id, b.id, 1);
    const task = await h.service.createTask({
      title: 'x',
      difficulty: 'epic',
      skills: [{ skillId: a.id }],
    });
    await h.service.completeTask(task.id);
    const view = (await snapshot()).trees.find((v) => v.tree.id === t.id);
    expect(view?.stats).toMatchObject({ total: 2, inProgress: 1, available: 1, locked: 0 });
    expect(view?.stats.progress).toBeCloseTo(1 / 20);
    expect((await snapshot()).statuses.get(a.id)?.xp).toBe(80);
    expect(skillXpForLevel(1)).toBe(50);
  });
});
