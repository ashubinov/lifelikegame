import { beforeEach, describe, expect, it } from 'vitest';
import { loadGoalsSnapshot } from '@/features/goals/load';
import type { Goal } from '@/domain/goals/types';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

const totalXp = (): Promise<number> => h.repos.xp.totalProfileXp();

const snapshot = () =>
  loadGoalsSnapshot(h.repos, { settings: h.settings, today: h.goals.todayOf(), timeZone: 'UTC' });

const goalIn = async (id: string): Promise<Goal> => {
  const goal = await h.repos.goals.get(id);
  if (!goal) throw new Error(`goal ${id} missing`);
  return goal;
};

describe('creating goals', () => {
  it('creates an active goal with defaults, appends it and announces it', async () => {
    const a = await h.goals.createGoal({ title: '  Learn Rust  ' });
    const b = await h.goals.createGoal({ title: 'Run', size: 'large', priority: 3 });
    expect(a).toMatchObject({
      title: 'Learn Rust',
      status: 'active',
      size: 'medium',
      progressMode: 'tasks',
      source: 'user',
    });
    expect(b).toMatchObject({ size: 'large', priority: 3 });
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    expect(h.eventsOf('goal.created')).toHaveLength(2);
  });

  it('starts a metric goal at its starting value', async () => {
    const goal = await h.goals.createGoal({
      title: 'Lose weight',
      progressMode: 'metric',
      metricStart: 90,
      metricTarget: 80,
    });
    expect(goal.metricCurrent).toBe(90);
  });

  it('rejects an empty title, a backwards period, a missing parent and a missing area', async () => {
    await expect(h.goals.createGoal({ title: '  ' })).rejects.toThrow();
    await expect(
      h.goals.createGoal({ title: 'x', startDate: '2026-12-01', targetDate: '2026-11-01' }),
    ).rejects.toMatchObject({ code: 'invalid_dates' });
    await expect(h.goals.createGoal({ title: 'x', parentGoalId: 'nope' })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(h.goals.createGoal({ title: 'x', areaId: 'nope' })).rejects.toMatchObject({
      code: 'area_not_found',
    });
  });

  it('can be undone and redone', async () => {
    const goal = await h.goals.createGoal({ title: 'Oops' });
    await h.undo.undo();
    expect(await h.repos.goals.listLive()).toEqual([]);
    await h.undo.redo();
    expect((await h.repos.goals.listLive()).map((g) => g.id)).toEqual([goal.id]);
  });

  it('creates sub-goals under a parent', async () => {
    const parent = await h.goals.createGoal({ title: 'Parent' });
    const child = await h.goals.createGoal({ title: 'Child', parentGoalId: parent.id });
    expect(child.parentGoalId).toBe(parent.id);
  });
});

describe('editing goals', () => {
  it('changes fields, bumps nothing when nothing changed, and undoes', async () => {
    const goal = await h.goals.createGoal({ title: 'A', why: 'because' });
    const updates = (): number => h.eventsOf('goal.updated').length;
    const before = updates();

    const edited = await h.goals.updateGoal(goal.id, { title: 'B', why: null, priority: 2 });
    expect(edited).toMatchObject({ title: 'B', why: null, priority: 2 });
    expect(updates()).toBe(before + 1);

    await h.goals.updateGoal(goal.id, { title: 'B' }); // no change
    expect(updates()).toBe(before + 1);

    await h.undo.undo();
    expect(await goalIn(goal.id)).toMatchObject({ title: 'A', why: 'because', priority: 1 });
    await h.undo.redo();
    expect(await goalIn(goal.id)).toMatchObject({ title: 'B', why: null });
  });

  it('validates the period against the stored dates', async () => {
    const goal = await h.goals.createGoal({ title: 'A', startDate: '2026-11-01' });
    await expect(h.goals.updateGoal(goal.id, { targetDate: '2026-10-01' })).rejects.toMatchObject({
      code: 'invalid_dates',
    });
    await expect(h.goals.updateGoal(goal.id, { targetDate: '2026-12-01' })).resolves.toMatchObject({
      targetDate: '2026-12-01',
    });
  });

  it('refuses a parent that would create a cycle', async () => {
    const a = await h.goals.createGoal({ title: 'A' });
    const b = await h.goals.createGoal({ title: 'B', parentGoalId: a.id });
    const c = await h.goals.createGoal({ title: 'C', parentGoalId: b.id });
    await expect(h.goals.updateGoal(a.id, { parentGoalId: a.id })).rejects.toMatchObject({
      code: 'invalid_parent',
    });
    await expect(h.goals.updateGoal(a.id, { parentGoalId: c.id })).rejects.toMatchObject({
      code: 'invalid_parent',
    });
    await expect(h.goals.updateGoal(c.id, { parentGoalId: a.id })).resolves.toMatchObject({
      parentGoalId: a.id,
    });
  });

  it('rejects an unknown area and a missing goal', async () => {
    const goal = await h.goals.createGoal({ title: 'A' });
    await expect(h.goals.updateGoal(goal.id, { areaId: 'nope' })).rejects.toMatchObject({
      code: 'area_not_found',
    });
    await expect(h.goals.updateGoal('nope', { title: 'x' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('accepts a seeded area', async () => {
    const [area] = await h.repos.areas.list();
    const goal = await h.goals.createGoal({ title: 'A', areaId: area?.id });
    expect(goal.areaId).toBe(area?.id);
  });
});

describe('reordering goals', () => {
  it('moves a goal and undoes the move', async () => {
    const a = await h.goals.createGoal({ title: 'A' });
    const b = await h.goals.createGoal({ title: 'B' });
    const c = await h.goals.createGoal({ title: 'C' });
    const items = [a, b, c].map((g) => ({ id: g.id, sortOrder: g.sortOrder }));

    await h.goals.reorderGoal(items, c.id, 0);
    expect((await h.repos.goals.listLive()).map((g) => g.title)).toEqual(['C', 'A', 'B']);
    await h.undo.undo();
    expect((await h.repos.goals.listLive()).map((g) => g.title)).toEqual(['A', 'B', 'C']);
    expect(h.eventsOf('goals.reordered')).toHaveLength(2);
  });
});

describe('completing a goal (docs/04-gamification.md §1.4)', () => {
  it.each([
    ['small', 100],
    ['medium', 250],
    ['large', 500],
    ['epic', 1000],
  ] as const)('a %s goal gives %d XP, once, with one ledger event', async (size, xp) => {
    const goal = await h.goals.createGoal({ title: 'G', size });
    const result = await h.goals.completeGoal(goal.id);

    expect(result).toMatchObject({ changed: true, xp, totalXp: xp });
    expect(result.goal).toMatchObject({
      status: 'completed',
      completedAt: '2026-11-07T12:00:00.000Z',
    });
    const events = await h.repos.xp.listForSource('goal', goal.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ amount: xp, reason: 'goal', countsForProfile: true });
    expect(await totalXp()).toBe(xp);

    // Completing again does nothing.
    expect((await h.goals.completeGoal(goal.id)).changed).toBe(false);
    expect(await totalXp()).toBe(xp);
  });

  it('announces completion with the time taken and the tasks done', async () => {
    const goal = await h.goals.createGoal({ title: 'G', startDate: '2026-11-01' });
    const task = await h.service.createTask({ title: 't', goalId: goal.id });
    await h.service.completeTask(task.id);
    h.events.length = 0;

    await h.goals.completeGoal(goal.id);
    expect(h.eventsOf('goal.completed')).toEqual([
      {
        type: 'goal.completed',
        goalId: goal.id,
        xp: 250,
        tasksDone: 1,
        daysTaken: 7, // 1 … 7 November, counted inclusively
        logicalDate: '2026-11-07',
      },
    ]);
    expect(h.eventsOf('xp.gained').map((e) => [e.amount, e.reason, e.taskId])).toEqual([
      [250, 'goal', null],
    ]);
  });

  it('counts a goal without a start date from the day it was created', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    h.clock.advanceDays(2);
    h.events.length = 0;
    await h.goals.completeGoal(goal.id);
    expect(h.eventsOf('goal.completed')[0]?.daysTaken).toBe(3);
  });

  it('records a level-up when the reward crosses a threshold', async () => {
    const goal = await h.goals.createGoal({ title: 'G', size: 'epic' });
    await h.goals.completeGoal(goal.id);
    // 1000 XP: past levels 2 (100), 3 (355), 4 (≈ 700) — one history row per level.
    expect(h.eventsOf('level.up')).toHaveLength(1);
    expect(h.eventsOf('level.up')[0]).toMatchObject({ from: 1 });
    expect((await h.repos.xp.levelHistory()).length).toBeGreaterThanOrEqual(3);
  });

  it('reopening takes the XP back and completing again awards it afresh', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.completeGoal(goal.id);
    const reopened = await h.goals.reopenGoal(goal.id);
    expect(reopened).toMatchObject({ changed: true, xpReverted: 250 });
    expect(reopened.goal).toMatchObject({ status: 'active', completedAt: null });
    expect(await totalXp()).toBe(0);
    expect(h.eventsOf('xp.reverted')).toHaveLength(1);

    await h.goals.completeGoal(goal.id);
    expect(await totalXp()).toBe(250);
    const events = await h.repos.xp.listForSource('goal', goal.id);
    expect(events).toHaveLength(2);
    expect(events.filter((e) => e.revertedAt === null)).toHaveLength(1);
  });

  it('undo reopens, redo completes again, with the XP following', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.completeGoal(goal.id);
    await h.undo.undo();
    expect(await goalIn(goal.id)).toMatchObject({ status: 'active', completedAt: null });
    expect(await totalXp()).toBe(0);
    await h.undo.redo();
    expect((await goalIn(goal.id)).status).toBe('completed');
    expect(await totalXp()).toBe(250);
  });

  it('a paused goal returns to paused when its completion is undone', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.setStatus(goal.id, 'paused');
    await h.goals.completeGoal(goal.id);
    await h.undo.undo();
    expect((await goalIn(goal.id)).status).toBe('paused');
  });

  it('abandoning gives no XP and takes none away', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const task = await h.service.createTask({ title: 't', goalId: goal.id });
    await h.service.completeTask(task.id);
    const before = await totalXp();
    await h.goals.setStatus(goal.id, 'abandoned');
    expect((await goalIn(goal.id)).status).toBe('abandoned');
    expect(await totalXp()).toBe(before);
    expect((await h.goals.completeGoal(goal.id)).changed).toBe(false);
  });

  it('pausing and resuming are undoable status changes', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.setStatus(goal.id, 'paused');
    expect((await goalIn(goal.id)).status).toBe('paused');
    await h.undo.undo();
    expect((await goalIn(goal.id)).status).toBe('active');
  });

  it('setting a status on a completed goal reopens it first (and reverts the XP)', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.completeGoal(goal.id);
    await h.goals.setStatus(goal.id, 'archived');
    expect(await goalIn(goal.id)).toMatchObject({ status: 'archived', completedAt: null });
    expect(await totalXp()).toBe(0);
  });

  it('saves a retrospective into the description, under its own heading', async () => {
    const goal = await h.goals.createGoal({ title: 'G', description: 'About' });
    await h.goals.completeGoal(goal.id);
    await h.goals.saveRetrospective(goal.id, 'It went well.', 'Ретроспектива');
    expect((await goalIn(goal.id)).description).toBe('About\n\n## Ретроспектива\n\nIt went well.');
    await h.goals.saveRetrospective(goal.id, '   ', 'Ретроспектива'); // empty: untouched
    expect((await goalIn(goal.id)).description).toContain('It went well.');
    await h.undo.undo();
    expect((await goalIn(goal.id)).description).toBe('About');
  });
});

describe('milestones', () => {
  it('creates, orders and edits milestones', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const a = await h.goals.createMilestone(goal.id, { title: 'A' });
    const b = await h.goals.createMilestone(goal.id, { title: 'B', dueDate: '2026-12-01' });
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    expect(b.dueDate).toBe('2026-12-01');

    const edited = await h.goals.updateMilestone(a.id, { title: 'A2', xpReward: 40 });
    expect(edited).toMatchObject({ title: 'A2', xpReward: 40 });
    await h.undo.undo();
    expect(await h.repos.goals.getMilestone(a.id)).toMatchObject({ title: 'A', xpReward: null });
  });

  it('rejects a milestone for a goal that does not exist', async () => {
    await expect(h.goals.createMilestone('nope', { title: 'x' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('gives 50 × the size factor, or its own reward, and takes it back on reopen', async () => {
    const goal = await h.goals.createGoal({ title: 'G', size: 'large' });
    const plain = await h.goals.createMilestone(goal.id, { title: 'plain' });
    const rich = await h.goals.createMilestone(goal.id, { title: 'rich', xpReward: 30 });

    expect(await h.goals.completeMilestone(plain.id)).toMatchObject({ changed: true, xp: 100 });
    expect(await h.goals.completeMilestone(rich.id)).toMatchObject({ changed: true, xp: 30 });
    expect(await totalXp()).toBe(130);
    expect((await h.repos.xp.listForSource('milestone', plain.id))[0]).toMatchObject({
      reason: 'milestone',
      amount: 100,
    });

    expect((await h.goals.completeMilestone(plain.id)).changed).toBe(false);
    expect(await h.goals.reopenMilestone(plain.id)).toMatchObject({
      changed: true,
      xpReverted: 100,
    });
    expect(await totalXp()).toBe(30);
    expect((await h.repos.goals.getMilestone(plain.id))?.completedAt).toBeNull();
  });

  it('toggles with the checkbox and undoes / redoes completion', async () => {
    const goal = await h.goals.createGoal({ title: 'G', size: 'small' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'M' });

    await h.goals.toggleMilestone(milestone.id);
    expect(await totalXp()).toBe(50);
    await h.undo.undo();
    expect((await h.repos.goals.getMilestone(milestone.id))?.status).toBe('open');
    expect(await totalXp()).toBe(0);
    await h.undo.redo();
    expect(await totalXp()).toBe(50);
    await h.goals.toggleMilestone(milestone.id);
    expect(await totalXp()).toBe(0);
  });

  it('reorders milestones with undo', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const a = await h.goals.createMilestone(goal.id, { title: 'A' });
    const b = await h.goals.createMilestone(goal.id, { title: 'B' });
    const c = await h.goals.createMilestone(goal.id, { title: 'C' });
    const items = [a, b, c].map((m) => ({ id: m.id, sortOrder: m.sortOrder }));

    await h.goals.reorderMilestone(goal.id, items, a.id, 2);
    expect((await h.repos.goals.listMilestones(goal.id)).map((m) => m.title)).toEqual([
      'B',
      'C',
      'A',
    ]);
    await h.undo.undo();
    expect((await h.repos.goals.listMilestones(goal.id)).map((m) => m.title)).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('deleting a milestone keeps its tasks (unlinked from it) and undo re-links them', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'M' });
    const task = await h.service.createTask({
      title: 't',
      goalId: goal.id,
      milestoneId: milestone.id,
    });

    await h.goals.deleteMilestone(milestone.id);
    expect(await h.repos.goals.listMilestones(goal.id)).toEqual([]);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({ goalId: goal.id, milestoneId: null });

    await h.undo.undo();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      goalId: goal.id,
      milestoneId: milestone.id,
    });
    expect(await h.repos.goals.listMilestones(goal.id)).toHaveLength(1);
  });

  it('keeps the XP of a finished milestone that is deleted (the ledger is history)', async () => {
    const goal = await h.goals.createGoal({ title: 'G', size: 'small' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'M' });
    await h.goals.completeMilestone(milestone.id);
    await h.goals.deleteMilestone(milestone.id);
    expect(await totalXp()).toBe(50);
  });
});

describe('deleting goals', () => {
  it('unlinks tasks, lifts sub-goals to the parent, and undo restores all of it', async () => {
    const top = await h.goals.createGoal({ title: 'Top' });
    const mid = await h.goals.createGoal({ title: 'Mid', parentGoalId: top.id });
    const leaf = await h.goals.createGoal({ title: 'Leaf', parentGoalId: mid.id });
    const milestone = await h.goals.createMilestone(mid.id, { title: 'M' });
    const task = await h.service.createTask({
      title: 't',
      goalId: mid.id,
      milestoneId: milestone.id,
    });

    await h.goals.deleteGoal(mid.id);
    expect((await h.repos.goals.listLive()).map((g) => g.title).sort()).toEqual(['Leaf', 'Top']);
    expect((await goalIn(leaf.id)).parentGoalId).toBe(top.id);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({ goalId: null, milestoneId: null });
    expect(h.eventsOf('goal.deleted')).toHaveLength(1);

    await h.undo.undo();
    expect((await h.repos.goals.listLive()).map((g) => g.title).sort()).toEqual([
      'Leaf',
      'Mid',
      'Top',
    ]);
    expect((await goalIn(leaf.id)).parentGoalId).toBe(mid.id);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      goalId: mid.id,
      milestoneId: milestone.id,
    });

    // Redo deletes again, and undoing that still restores everything.
    await h.undo.redo();
    expect((await h.repos.goals.get(mid.id))?.deletedAt).not.toBeNull();
    await h.undo.undo();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({ goalId: mid.id });
  });

  it('keeps the XP a completed goal earned', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.completeGoal(goal.id);
    await h.goals.deleteGoal(goal.id);
    expect(await totalXp()).toBe(250);
  });

  it('ignores deleting a goal twice', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.deleteGoal(goal.id);
    await h.goals.deleteGoal(goal.id);
    expect(h.eventsOf('goal.deleted')).toHaveLength(1);
  });
});

describe('task ↔ goal links (invariant 2)', () => {
  it('links a task to a goal and a milestone of that goal', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'M' });
    const task = await h.service.createTask({
      title: 't',
      goalId: goal.id,
      milestoneId: milestone.id,
    });
    expect(task).toMatchObject({ goalId: goal.id, milestoneId: milestone.id });
  });

  it('a milestone given without a goal brings its goal along', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'M' });
    const task = await h.service.createTask({ title: 't', milestoneId: milestone.id });
    expect(task).toMatchObject({ goalId: goal.id, milestoneId: milestone.id });
  });

  it('rejects a milestone of another goal, and unknown goals or milestones', async () => {
    const a = await h.goals.createGoal({ title: 'A' });
    const b = await h.goals.createGoal({ title: 'B' });
    const ofB = await h.goals.createMilestone(b.id, { title: 'M' });
    await expect(
      h.service.createTask({ title: 't', goalId: a.id, milestoneId: ofB.id }),
    ).rejects.toMatchObject({ code: 'milestone_mismatch' });
    await expect(h.service.createTask({ title: 't', goalId: 'nope' })).rejects.toMatchObject({
      code: 'goal_not_found',
    });
    await expect(
      h.service.createTask({ title: 't', goalId: a.id, milestoneId: 'nope' }),
    ).rejects.toMatchObject({ code: 'milestone_not_found' });

    const task = await h.service.createTask({ title: 't', goalId: a.id });
    await expect(
      h.service.updateTask(task.id, { goalId: a.id, milestoneId: ofB.id }),
    ).rejects.toMatchObject({ code: 'milestone_mismatch' });
  });

  it('moving a task to another goal drops a milestone of the old one; undo brings both back', async () => {
    const a = await h.goals.createGoal({ title: 'A' });
    const b = await h.goals.createGoal({ title: 'B' });
    const ofA = await h.goals.createMilestone(a.id, { title: 'MA' });
    const task = await h.service.createTask({ title: 't', goalId: a.id, milestoneId: ofA.id });

    const moved = await h.service.updateTask(task.id, { goalId: b.id });
    expect(moved).toMatchObject({ goalId: b.id, milestoneId: null });
    await h.undo.undo();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({ goalId: a.id, milestoneId: ofA.id });
  });

  it('clearing the goal clears the milestone; picking a milestone elsewhere switches the goal', async () => {
    const a = await h.goals.createGoal({ title: 'A' });
    const b = await h.goals.createGoal({ title: 'B' });
    const ofA = await h.goals.createMilestone(a.id, { title: 'MA' });
    const ofB = await h.goals.createMilestone(b.id, { title: 'MB' });
    const task = await h.service.createTask({ title: 't', goalId: a.id, milestoneId: ofA.id });

    expect(await h.service.updateTask(task.id, { milestoneId: ofB.id })).toMatchObject({
      goalId: b.id,
      milestoneId: ofB.id,
    });
    expect(await h.service.updateTask(task.id, { goalId: null })).toMatchObject({
      goalId: null,
      milestoneId: null,
    });
  });

  it('a task whose goal was deleted behaves as an inbox task again', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const task = await h.service.createTask({ title: 't', goalId: goal.id });
    await h.goals.deleteGoal(goal.id);
    const open = await h.repos.tasks.listOpenTopLevel();
    expect(open.find((t) => t.id === task.id)?.goalId).toBeNull();
  });
});

describe('progress through the whole stack', () => {
  it('weights tasks by difficulty and follows completion, un-completion and deletion', async () => {
    const goal = await h.goals.createGoal({ title: 'G', progressMode: 'tasks' });
    const hard = await h.service.createTask({ title: 'hard', goalId: goal.id, difficulty: 'hard' }); // 40
    const easy = await h.service.createTask({ title: 'easy', goalId: goal.id, difficulty: 'easy' }); // 10

    let view = (await snapshot()).views.get(goal.id);
    expect(view?.progress).toBe(0);
    expect(view?.tasks).toMatchObject({ done: 0, total: 2 });

    await h.service.completeTask(hard.id);
    view = (await snapshot()).views.get(goal.id);
    expect(view?.progress).toBeCloseTo(40 / 50);
    expect(view?.readyToComplete).toBe(false);

    await h.service.completeTask(easy.id);
    view = (await snapshot()).views.get(goal.id);
    expect(view?.progress).toBe(1);
    expect(view?.readyToComplete).toBe(true);
    expect((await h.goals.readyToComplete(goal.id))?.id).toBe(goal.id);

    await h.service.uncompleteTask(easy.id);
    expect((await snapshot()).views.get(goal.id)?.progress).toBeCloseTo(40 / 50);

    await h.service.setStatus(easy.id, 'cancelled'); // cancelled tasks leave the denominator
    expect((await snapshot()).views.get(goal.id)?.progress).toBe(1);

    await h.service.deleteTask(hard.id);
    expect((await snapshot()).views.get(goal.id)?.tasks.total).toBe(0);
  });

  it('counts subtasks through their parents only', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    const parent = await h.service.createTask({ title: 'p', goalId: goal.id, difficulty: 'easy' });
    await h.service.createTask({ title: 's', parentTaskId: parent.id, goalId: goal.id });
    expect((await snapshot()).views.get(goal.id)?.tasks.total).toBe(1);
  });

  it('measures milestones mode by done milestones and suggests completion at 100%', async () => {
    const goal = await h.goals.createGoal({ title: 'G', progressMode: 'milestones' });
    const a = await h.goals.createMilestone(goal.id, { title: 'A' });
    const b = await h.goals.createMilestone(goal.id, { title: 'B' });
    await h.goals.completeMilestone(a.id);
    expect((await snapshot()).views.get(goal.id)?.progress).toBe(0.5);
    expect(await h.goals.readyToComplete(goal.id)).toBeNull();
    await h.goals.completeMilestone(b.id);
    expect((await h.goals.readyToComplete(goal.id))?.id).toBe(goal.id);
  });

  it('measures a decreasing metric (weight loss) and follows logged values', async () => {
    const goal = await h.goals.createGoal({
      title: 'Weight',
      progressMode: 'metric',
      metricUnit: 'kg',
      metricStart: 90,
      metricTarget: 80,
    });
    await h.goals.logMetric(goal.id, { value: 85, note: 'week 1' });
    let view = (await snapshot()).views.get(goal.id);
    expect(view?.progress).toBe(0.5);
    expect((await goalIn(goal.id)).metricCurrent).toBe(85);

    const second = await h.goals.logMetric(goal.id, { value: 82 });
    expect((await snapshot()).views.get(goal.id)?.progress).toBeCloseTo(0.8);

    // Deleting the latest entry falls back to the previous value.
    await h.goals.removeMetricLog(goal.id, second.id);
    expect((await goalIn(goal.id)).metricCurrent).toBe(85);
    view = (await snapshot()).views.get(goal.id);
    expect(view?.progress).toBe(0.5);
  });

  it('logging a metric value can be undone and redone', async () => {
    const goal = await h.goals.createGoal({
      title: 'Run',
      progressMode: 'metric',
      metricStart: 0,
      metricTarget: 100,
    });
    await h.goals.logMetric(goal.id, { value: 30 });
    await h.undo.undo();
    expect((await goalIn(goal.id)).metricCurrent).toBe(0);
    expect(await h.repos.goals.listMetricLogs(goal.id)).toEqual([]);
    await h.undo.redo();
    expect((await goalIn(goal.id)).metricCurrent).toBe(30);
    expect(await h.repos.goals.listMetricLogs(goal.id)).toHaveLength(1);
  });

  it('follows the manual slider', async () => {
    const goal = await h.goals.createGoal({
      title: 'G',
      progressMode: 'manual',
      manualProgress: 0.25,
    });
    expect((await snapshot()).views.get(goal.id)?.progress).toBe(0.25);
    await h.goals.updateGoal(goal.id, { manualProgress: 0.6 });
    expect((await snapshot()).views.get(goal.id)?.progress).toBe(0.6);
  });

  it('rolls sub-goals up into a parent that asks for it', async () => {
    const parent = await h.goals.createGoal({
      title: 'P',
      size: 'medium',
      includeSubgoals: true,
    });
    await h.goals.createGoal({
      title: 'half',
      parentGoalId: parent.id,
      size: 'medium',
      progressMode: 'manual',
      manualProgress: 0.5,
    });
    await h.goals.createGoal({
      title: 'done',
      parentGoalId: parent.id,
      size: 'medium',
      progressMode: 'manual',
      manualProgress: 1,
    });
    expect((await snapshot()).views.get(parent.id)?.progress).toBe(0.75);
    await h.goals.updateGoal(parent.id, { includeSubgoals: false });
    expect((await snapshot()).views.get(parent.id)?.progress).toBe(0);
  });

  it('reports pace from the creation date when the goal has no start date', async () => {
    const goal = await h.goals.createGoal({
      title: 'G',
      targetDate: '2026-11-27',
      progressMode: 'manual',
      manualProgress: 0,
    });
    // Created on 7 Nov, deadline 27 Nov: today is day 0 of 20 → on track.
    expect((await snapshot()).views.get(goal.id)?.pace?.status).toBe('on_track');
    h.clock.advanceDays(10);
    const later = (await snapshot()).views.get(goal.id)?.pace;
    expect(later).toMatchObject({ expected: 0.5, status: 'behind', daysLeft: 10 });
  });

  it('counts tasks planned for today and for the rest of the week', async () => {
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.service.createTask({ title: 'a', goalId: goal.id, scheduledDate: '2026-11-07' });
    await h.service.createTask({ title: 'b', goalId: goal.id, scheduledDate: '2026-11-08' });
    await h.service.createTask({ title: 'c', goalId: goal.id, scheduledDate: '2026-11-20' });
    const view = (await snapshot()).views.get(goal.id);
    // 7 Nov 2026 is a Saturday: the Monday-based week ends on Sunday the 8th.
    expect(view).toMatchObject({ plannedToday: 1, plannedWeek: 2 });
  });
});

describe('a goal over several days (docs/testing.md scenario)', () => {
  it('create → add tasks → complete over days → assert XP, progress, stats, completion', async () => {
    const goal = await h.goals.createGoal({ title: 'Read a book', size: 'small' });
    const m1 = await h.goals.createMilestone(goal.id, { title: 'Part 1' });
    const m2 = await h.goals.createMilestone(goal.id, { title: 'Part 2' });
    const t1 = await h.service.createTask({
      title: 'ch 1',
      goalId: goal.id,
      milestoneId: m1.id,
      difficulty: 'medium',
    });
    const t2 = await h.service.createTask({
      title: 'ch 2',
      goalId: goal.id,
      milestoneId: m1.id,
      difficulty: 'medium',
    });
    const t3 = await h.service.createTask({
      title: 'ch 3',
      goalId: goal.id,
      milestoneId: m2.id,
      difficulty: 'medium',
    });

    await h.service.completeTask(t1.id); // day 1
    h.clock.advanceDays(1);
    await h.service.completeTask(t2.id); // day 2
    await h.goals.completeMilestone(m1.id); // +50 (small)
    h.clock.advanceDays(1);
    await h.service.completeTask(t3.id); // day 3
    await h.goals.completeMilestone(m2.id);

    const view = (await snapshot()).views.get(goal.id);
    expect(view).toMatchObject({ progress: 1, readyToComplete: true });
    expect(view?.tasks).toMatchObject({ done: 3, total: 3 });

    const done = await h.goals.completeGoal(goal.id);
    expect(done).toMatchObject({ changed: true, xp: 100, tasksDone: 3, daysTaken: 3 });

    const xpByDate = await h.repos.goals.xpByDate(goal.id);
    expect(xpByDate.map((entry) => entry.date)).toEqual(['2026-11-07', '2026-11-08', '2026-11-09']);
    const taskXp = (await h.repos.xp.listForSource('task', t1.id))[0]?.amount ?? 0;
    expect(taskXp).toBeGreaterThan(0);
    expect(await h.repos.goals.doneCountsByDate(goal.id)).toEqual([
      { date: '2026-11-07', amount: 1 },
      { date: '2026-11-08', amount: 1 },
      { date: '2026-11-09', amount: 1 },
    ]);

    // The goal's total is its tasks + 2 milestones + the completion.
    const goalTotal = xpByDate.reduce((sum, entry) => sum + entry.amount, 0);
    const taskTotal = (
      await Promise.all([t1, t2, t3].map((t) => h.repos.xp.listForSource('task', t.id)))
    )
      .flat()
      .reduce((sum, event) => sum + event.amount, 0);
    expect(goalTotal).toBe(taskTotal + 50 + 50 + 100);
    expect(await totalXp()).toBe(goalTotal);
  });
});

describe('life areas', () => {
  it('creates, edits and deletes an area; deleting keeps the goals and undo re-links them', async () => {
    const area = await h.areas.createArea({
      name: ' Путешествия ',
      color: '#6b8afd',
      icon: 'plane',
    });
    expect(area).toMatchObject({ name: 'Путешествия', icon: 'plane' });
    expect(area.sortOrder).toBe(7); // after the six seeded areas

    const goal = await h.goals.createGoal({ title: 'Trip', areaId: area.id });
    expect(await h.areas.updateArea(area.id, { name: 'Поездки' })).toMatchObject({
      name: 'Поездки',
    });

    await h.areas.deleteArea(area.id);
    expect(await h.repos.areas.get(area.id)).toBeUndefined();
    expect((await goalIn(goal.id)).areaId).toBeNull();

    await h.undo.undo();
    expect(await h.repos.areas.get(area.id)).toMatchObject({
      name: 'Поездки',
      createdAt: area.createdAt,
    });
    expect((await goalIn(goal.id)).areaId).toBe(area.id);
    await h.undo.redo();
    expect((await goalIn(goal.id)).areaId).toBeNull();
    expect(h.eventsOf('areas.changed').length).toBeGreaterThanOrEqual(4);
  });

  it('reorders areas with undo and validates names and ids', async () => {
    const list = await h.repos.areas.list();
    const items = list.map((a) => ({ id: a.id, sortOrder: a.sortOrder }));
    const last = list[list.length - 1];
    await h.areas.reorderArea(items, last?.id ?? '', 0);
    expect((await h.repos.areas.list())[0]?.id).toBe(last?.id);
    await h.undo.undo();
    expect((await h.repos.areas.list()).at(-1)?.id).toBe(last?.id);

    await expect(h.areas.createArea({ name: '   ' })).rejects.toThrow();
    await expect(h.areas.updateArea('nope', { name: 'x' })).rejects.toMatchObject({
      code: 'area_not_found',
    });
  });
});
