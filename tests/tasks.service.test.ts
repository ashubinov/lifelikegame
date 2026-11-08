import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

const totalXp = (): Promise<number> => h.repos.xp.totalProfileXp();

describe('creating tasks', () => {
  it('creates an open task with the default difficulty from settings and appends it', async () => {
    const a = await h.service.createTask({ title: '  First  ' });
    const b = await h.service.createTask({ title: 'Second', difficulty: 'hard' });
    expect(a).toMatchObject({ title: 'First', status: 'todo', difficulty: 'easy', source: 'user' });
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    expect(h.eventsOf('task.created')).toHaveLength(2);
  });

  it('subtasks default to trivial and may not nest further', async () => {
    const parent = await h.service.createTask({ title: 'Parent' });
    const sub = await h.service.createTask({ title: 'Sub', parentTaskId: parent.id });
    expect(sub).toMatchObject({ parentTaskId: parent.id, difficulty: 'trivial' });
    await expect(
      h.service.createTask({ title: 'Deep', parentTaskId: sub.id }),
    ).rejects.toMatchObject({
      code: 'invalid_parent',
    });
    await expect(
      h.service.createTask({ title: 'Orphan', parentTaskId: 'missing' }),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('drops a time that has no date and normalises tags', async () => {
    const task = await h.service.createTask({
      title: 'x',
      scheduledTime: '10:00',
      tags: ['#a', 'A', 'b'],
    });
    expect(task.scheduledTime).toBeNull();
    expect(task.tags).toEqual(['a', 'b']);
  });

  it('rejects an empty title', async () => {
    await expect(h.service.createTask({ title: '   ' })).rejects.toThrow();
  });

  it('can be undone and redone', async () => {
    const task = await h.service.createTask({ title: 'Oops' });
    await h.undo.undo();
    expect(await h.repos.tasks.listOpenTopLevel()).toEqual([]);
    await h.undo.redo();
    expect((await h.repos.tasks.listOpenTopLevel()).map((t) => t.id)).toEqual([task.id]);
  });
});

describe('completing a task (docs/04-gamification.md §1.1)', () => {
  it('writes one profile XP event and marks the task done', async () => {
    const task = await h.service.createTask({ title: 'Read', difficulty: 'medium' });
    const result = await h.service.completeTask(task.id);

    expect(result).toMatchObject({ changed: true, xp: 20, totalXp: 20 });
    expect(result.task).toMatchObject({
      status: 'done',
      completedDate: '2026-11-07',
      completedAt: '2026-11-07T12:00:00.000Z',
    });
    const events = await h.repos.xp.listForSource('task', task.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      amount: 20,
      reason: 'task',
      countsForProfile: true,
      revertedAt: null,
    });
    expect(events[0]?.meta).toMatchObject({ base: 20, difficulty: 'medium' });
    expect(await totalXp()).toBe(20);
  });

  it('uses the subtask reason and trivial XP for subtasks', async () => {
    const parent = await h.service.createTask({ title: 'P' });
    const sub = await h.service.createTask({ title: 'S', parentTaskId: parent.id });
    await h.service.completeTask(sub.id);
    const [event] = await h.repos.xp.listForSource('task', sub.id);
    expect(event).toMatchObject({ amount: 5, reason: 'subtask' });
  });

  it('applies the on-time bonus only up to the due date', async () => {
    const onTime = await h.service.createTask({
      title: 'a',
      difficulty: 'medium',
      dueDate: '2026-11-07',
    });
    const late = await h.service.createTask({
      title: 'b',
      difficulty: 'medium',
      dueDate: '2026-11-06',
    });
    expect((await h.service.completeTask(onTime.id)).xp).toBe(22);
    expect((await h.service.completeTask(late.id)).xp).toBe(20);
  });

  it('honours xp_override', async () => {
    const task = await h.service.createTask({ title: 'x', xpOverride: 7 });
    expect((await h.service.completeTask(task.id)).xp).toBe(7);
  });

  it('emits task.completed and xp.gained after the commit', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'hard' });
    await h.service.completeTask(task.id);
    expect(h.eventsOf('task.completed')[0]).toMatchObject({
      taskId: task.id,
      xp: 40,
      logicalDate: '2026-11-07',
    });
    expect(h.eventsOf('xp.gained')[0]).toMatchObject({ amount: 40, taskId: task.id, totalXp: 40 });
  });

  it('completing an already finished task changes nothing (no duplicate events)', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.completeTask(task.id);
    const second = await h.service.completeTask(task.id);
    expect(second.changed).toBe(false);
    expect(await h.repos.xp.listForSource('task', task.id)).toHaveLength(1);
    expect(h.eventsOf('xp.gained')).toHaveLength(1);
  });

  it('a cancelled task cannot be completed', async () => {
    const task = await h.service.createTask({ title: 'x' });
    await h.service.setStatus(task.id, 'cancelled');
    expect((await h.service.completeTask(task.id)).changed).toBe(false);
    expect(await totalXp()).toBe(0);
  });
});

describe('un-checking (reverting XP)', () => {
  it('reverts every XP event of the task and reopens it', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.completeTask(task.id);
    const result = await h.service.uncompleteTask(task.id);

    expect(result).toMatchObject({ changed: true, xpReverted: 20, totalXp: 0 });
    expect(result.task).toMatchObject({ status: 'todo', completedAt: null, completedDate: null });
    expect(await totalXp()).toBe(0);
    const events = await h.repos.xp.listForSource('task', task.id);
    expect(events).toHaveLength(1); // the ledger keeps the row
    expect(events[0]?.revertedAt).not.toBeNull();
    expect(h.eventsOf('xp.reverted')[0]).toMatchObject({ amount: 20, sourceId: task.id });
  });

  it('un-check then re-check leaves total XP unchanged and creates no duplicates', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'hard' });
    await h.service.completeTask(task.id);
    const first = await totalXp();
    await h.service.uncompleteTask(task.id);
    await h.service.completeTask(task.id);
    expect(await totalXp()).toBe(first);
    const live = (await h.repos.xp.listForSource('task', task.id)).filter(
      (e) => e.revertedAt === null,
    );
    expect(live).toHaveLength(1);
  });

  it('un-checking an open task is a no-op', async () => {
    const task = await h.service.createTask({ title: 'x' });
    expect((await h.service.uncompleteTask(task.id)).changed).toBe(false);
  });

  it('Ctrl+Z on a completion reverts the XP; redo re-awards it', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.completeTask(task.id);
    await h.undo.undo(); // undoes the completion
    expect(await totalXp()).toBe(0);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('todo');
    await h.undo.redo();
    expect(await totalXp()).toBe(20);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('done');
  });

  it('undoing the completion of an in-progress task restores in_progress', async () => {
    const task = await h.service.createTask({ title: 'x' });
    await h.service.setStatus(task.id, 'in_progress');
    await h.service.completeTask(task.id);
    await h.undo.undo();
    expect((await h.repos.tasks.get(task.id))?.status).toBe('in_progress');
  });
});

describe('anti-farm', () => {
  it('the 11th trivial task of a day gets half XP and the 21st a quarter', async () => {
    const amounts: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      const task = await h.service.createTask({ title: `t${i}`, difficulty: 'trivial' });
      amounts.push((await h.service.completeTask(task.id)).xp);
    }
    expect(amounts.slice(0, 10)).toEqual(Array<number>(10).fill(5));
    expect(amounts[10]).toBe(3); // 5 × 0.5 = 2.5 → 3
    expect(amounts[19]).toBe(3);
    expect(amounts[20]).toBe(1); // 5 × 0.25 = 1.25 → 1
  });

  it('does not reduce medium tasks, and a new day starts from zero', async () => {
    for (let i = 0; i < 12; i += 1) {
      const task = await h.service.createTask({ title: `m${i}`, difficulty: 'medium' });
      expect((await h.service.completeTask(task.id)).xp).toBeGreaterThanOrEqual(20);
    }
    h.clock.advanceDays(1);
    const next = await h.service.createTask({ title: 'next', difficulty: 'trivial' });
    expect((await h.service.completeTask(next.id)).xp).toBeGreaterThanOrEqual(5);
  });
});

describe('day boundary', () => {
  it('a completion at 01:30 counts for the previous logical day', async () => {
    h = createHarness('2026-11-08T01:30:00.000Z');
    const task = await h.service.createTask({ title: 'night owl', difficulty: 'medium' });
    const result = await h.service.completeTask(task.id);
    expect(result.task.completedDate).toBe('2026-11-07');
    expect(h.eventsOf('xp.gained')[0]?.logicalDate).toBe('2026-11-07');
    expect(await h.repos.xp.profileXpOn('2026-11-07')).toBe(20);
    expect(await h.repos.xp.profileXpOn('2026-11-08')).toBe(0);
  });

  it('at 04:00 the new day begins', async () => {
    h = createHarness('2026-11-08T04:00:00.000Z');
    const task = await h.service.createTask({ title: 'morning' });
    expect((await h.service.completeTask(task.id)).task.completedDate).toBe('2026-11-08');
  });
});

describe('global streak bonus', () => {
  it('grows the XP bonus as consecutive active days accumulate (and never above +15%)', async () => {
    const xp: number[] = [];
    for (let day = 0; day < 35; day += 1) {
      const task = await h.service.createTask({ title: `d${day}`, difficulty: 'epic' });
      xp.push((await h.service.completeTask(task.id)).xp);
      h.clock.advanceDays(1);
    }
    expect(xp[0]).toBe(80); // no streak yet
    expect(xp[1]).toBe(80); // 1 day × 0.5% = 80.4 → 80
    expect(xp[10]).toBe(84); // 10 days → ×1.05
    expect(xp[34]).toBe(92); // capped at 30 days → ×1.15 = 92
  });

  it('a skipped day resets it', async () => {
    for (let day = 0; day < 20; day += 1) {
      const task = await h.service.createTask({ title: `d${day}`, difficulty: 'epic' });
      await h.service.completeTask(task.id);
      h.clock.advanceDays(1);
    }
    h.clock.advanceDays(1); // a whole day without activity
    const task = await h.service.createTask({ title: 'after the gap', difficulty: 'epic' });
    expect((await h.service.completeTask(task.id)).xp).toBe(80);
  });

  it('un-check and re-check on the same day yields the same bonus', async () => {
    for (let day = 0; day < 10; day += 1) {
      const task = await h.service.createTask({ title: `d${day}`, difficulty: 'epic' });
      await h.service.completeTask(task.id);
      h.clock.advanceDays(1);
    }
    const task = await h.service.createTask({ title: 'today', difficulty: 'epic' });
    const first = (await h.service.completeTask(task.id)).xp;
    await h.service.uncompleteTask(task.id);
    expect((await h.service.completeTask(task.id)).xp).toBe(first);
  });

  it('raises the cached best streak on the profile', async () => {
    for (let day = 0; day < 4; day += 1) {
      const task = await h.service.createTask({ title: `d${day}` });
      await h.service.completeTask(task.id);
      h.clock.advanceDays(1);
    }
    expect((await h.repos.profile.get()).bestStreak).toBe(4);
  });
});

describe('levels (docs/04-gamification.md §2)', () => {
  it('levels up at 100 XP, records level_history and emits level.up once', async () => {
    const big = await h.service.createTask({ title: 'big', xpOverride: 99 });
    await h.service.completeTask(big.id);
    expect(h.eventsOf('level.up')).toHaveLength(0);

    const small = await h.service.createTask({ title: 'small', xpOverride: 1 });
    const result = await h.service.completeTask(small.id);
    expect(result.levelUp).toEqual({ from: 1, to: 2, levels: [2] });
    expect(h.eventsOf('level.up')).toEqual([
      expect.objectContaining({ type: 'level.up', from: 1, to: 2, totalXp: 100 }),
    ]);
    expect((await h.repos.xp.levelHistory()).map((row) => row.level)).toEqual([2]);
  });

  it('records every level crossed by a single large reward', async () => {
    const task = await h.service.createTask({ title: 'epic quest', xpOverride: 900 });
    const result = await h.service.completeTask(task.id);
    expect(result.levelUp?.levels).toEqual([2, 3, 4]);
    expect((await h.repos.xp.levelHistory()).map((row) => row.level)).toEqual([2, 3, 4]);
  });

  it('reverting below a threshold keeps the history and never repeats the level-up', async () => {
    const task = await h.service.createTask({ title: 'q', xpOverride: 150 });
    await h.service.completeTask(task.id);
    await h.service.uncompleteTask(task.id);
    expect(await h.repos.xp.highestLevelReached()).toBe(2);
    expect(await h.repos.xp.levelHistory()).toHaveLength(1);

    await h.service.completeTask(task.id); // back above the threshold
    expect(h.eventsOf('level.up')).toHaveLength(1); // not announced a second time
    expect(await h.repos.xp.levelHistory()).toHaveLength(1);
  });

  it('announces the level again when de-levelling is allowed', async () => {
    h.configure({ 'gamification.allow_delevel': true });
    const task = await h.service.createTask({ title: 'q', xpOverride: 150 });
    await h.service.completeTask(task.id);
    await h.service.uncompleteTask(task.id);
    await h.service.completeTask(task.id);
    expect(h.eventsOf('level.up')).toHaveLength(2);
  });
});

describe('subtasks', () => {
  it('suggests finishing the parent when the last subtask is done, and never forces it', async () => {
    const parent = await h.service.createTask({ title: 'P' });
    const a = await h.service.createTask({ title: 'a', parentTaskId: parent.id });
    const b = await h.service.createTask({ title: 'b', parentTaskId: parent.id });

    await h.service.completeTask(a.id);
    expect(h.eventsOf('task.completed')[0]?.allSubtasksDone).toBe(false);
    await h.service.completeTask(b.id);
    expect(h.eventsOf('task.completed')[1]?.allSubtasksDone).toBe(true);
    expect((await h.repos.tasks.get(parent.id))?.status).toBe('todo'); // invariant 3
  });

  it('completing the parent does not complete its subtasks', async () => {
    const parent = await h.service.createTask({ title: 'P' });
    const sub = await h.service.createTask({ title: 's', parentTaskId: parent.id });
    await h.service.completeTask(parent.id);
    expect((await h.repos.tasks.get(sub.id))?.status).toBe('todo');
  });

  it('cancelled subtasks do not block the "all done" suggestion', async () => {
    const parent = await h.service.createTask({ title: 'P' });
    const a = await h.service.createTask({ title: 'a', parentTaskId: parent.id });
    const b = await h.service.createTask({ title: 'b', parentTaskId: parent.id });
    await h.service.setStatus(b.id, 'cancelled');
    await h.service.completeTask(a.id);
    expect(h.eventsOf('task.completed')[0]?.allSubtasksDone).toBe(true);
  });
});

describe('editing', () => {
  it('updates fields, emits an event, and can be undone and redone', async () => {
    const task = await h.service.createTask({
      title: 'Old',
      difficulty: 'easy',
      scheduledDate: '2026-11-07',
    });
    await h.service.updateTask(task.id, { title: 'New', difficulty: 'hard', tags: ['x'] });
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      title: 'New',
      difficulty: 'hard',
      tags: ['x'],
    });

    await h.undo.undo();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      title: 'Old',
      difficulty: 'easy',
      tags: [],
    });
    await h.undo.redo();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      title: 'New',
      difficulty: 'hard',
      tags: ['x'],
    });
  });

  it('does nothing (no event, no undo entry) when nothing changed', async () => {
    const task = await h.service.createTask({ title: 'Same' });
    h.undo.clear();
    h.events.length = 0;
    await h.service.updateTask(task.id, { title: 'Same' });
    expect(h.eventsOf('task.updated')).toHaveLength(0);
    expect(h.undo.canUndo).toBe(false);
  });

  it('rescheduling by hand resets the carry-over counter; undo brings it back', async () => {
    const task = await h.service.createTask({ title: 'x', scheduledDate: '2026-11-04' });
    await h.repos.tasks.update(task.id, { rolloverCount: 3 });
    await h.service.updateTask(task.id, { scheduledDate: '2026-11-09' });
    expect((await h.repos.tasks.get(task.id))?.rolloverCount).toBe(0);
    await h.undo.undo();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      scheduledDate: '2026-11-04',
      rolloverCount: 3,
    });
  });

  it('clearing the date also clears the time', async () => {
    const task = await h.service.createTask({
      title: 'x',
      scheduledDate: '2026-11-07',
      scheduledTime: '10:00',
    });
    await h.service.updateTask(task.id, { scheduledDate: null });
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      scheduledDate: null,
      scheduledTime: null,
    });
  });

  it('rejects invalid values and unknown tasks', async () => {
    const task = await h.service.createTask({ title: 'x' });
    await expect(h.service.updateTask(task.id, { title: '' })).rejects.toThrow();
    await expect(h.service.updateTask(task.id, { scheduledDate: '2026-13-40' })).rejects.toThrow();
    await expect(h.service.updateTask('missing', { title: 'y' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('changing difficulty after completion does not rewrite the awarded XP', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'easy' });
    await h.service.completeTask(task.id);
    await h.service.updateTask(task.id, { difficulty: 'epic' });
    expect(await totalXp()).toBe(10);
  });
});

describe('deleting', () => {
  it('soft-deletes, hides the task, and undo restores it with its subtasks', async () => {
    const parent = await h.service.createTask({ title: 'P' });
    await h.service.createTask({ title: 's', parentTaskId: parent.id });
    await h.service.deleteTask(parent.id);
    expect(await h.repos.tasks.listOpenTopLevel()).toEqual([]);
    expect((await h.repos.tasks.get(parent.id))?.deletedAt).not.toBeNull();

    await h.undo.undo();
    const [restored] = await h.repos.tasks.listOpenTopLevel();
    expect(restored?.id).toBe(parent.id);
    expect(restored?.children).toHaveLength(1);
  });

  it('keeps the XP of a finished task that is deleted (history is not rewritten)', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.completeTask(task.id);
    await h.service.deleteTask(task.id);
    expect(await totalXp()).toBe(20);
  });

  it('deleting twice or an unknown id is harmless', async () => {
    const task = await h.service.createTask({ title: 'x' });
    await h.service.deleteTask(task.id);
    await h.service.deleteTask(task.id);
    await h.service.deleteTask('missing');
    expect(h.eventsOf('task.deleted')).toHaveLength(1);
  });
});

describe('ordering and hierarchy', () => {
  it('reorders and undoes', async () => {
    const a = await h.service.createTask({ title: 'a' });
    const b = await h.service.createTask({ title: 'b' });
    const c = await h.service.createTask({ title: 'c' });
    const items = [a, b, c].map((t) => ({ id: t.id, sortOrder: t.sortOrder }));

    await h.service.reorderTask(items, c.id, 0);
    expect((await h.repos.tasks.listOpenTopLevel()).map((t) => t.title)).toEqual(['c', 'a', 'b']);
    await h.undo.undo();
    expect((await h.repos.tasks.listOpenTopLevel()).map((t) => t.title)).toEqual(['a', 'b', 'c']);
  });

  it('indents a task under the one above and outdents it again', async () => {
    const a = await h.service.createTask({ title: 'a' });
    const b = await h.service.createTask({ title: 'b' });
    await h.service.setParent(b.id, a.id);
    const [node] = await h.repos.tasks.listOpenTopLevel();
    expect(node?.children.map((t) => t.id)).toEqual([b.id]);

    await h.service.setParent(b.id, null);
    expect((await h.repos.tasks.listOpenTopLevel()).map((t) => t.title)).toEqual(['a', 'b']);
  });

  it('outdenting places the task right after its former parent', async () => {
    const a = await h.service.createTask({ title: 'a' });
    const b = await h.service.createTask({ title: 'b' });
    const sub = await h.service.createTask({ title: 'sub', parentTaskId: a.id });
    await h.service.setParent(sub.id, null);
    expect((await h.repos.tasks.listOpenTopLevel()).map((t) => t.title)).toEqual(['a', 'sub', 'b']);
    expect(b.id).toBeTruthy();
  });

  it('refuses to nest a task that has subtasks, or to nest under a subtask or itself', async () => {
    const a = await h.service.createTask({ title: 'a' });
    const b = await h.service.createTask({ title: 'b' });
    const c = await h.service.createTask({ title: 'c' });
    await h.service.createTask({ title: 'a1', parentTaskId: a.id });
    await expect(h.service.setParent(a.id, b.id)).rejects.toMatchObject({ code: 'invalid_parent' });
    await h.service.setParent(c.id, b.id);
    const sub = (await h.repos.tasks.listChildren(b.id))[0];
    await expect(h.service.setParent(a.id, sub?.id ?? '')).rejects.toMatchObject({
      code: 'invalid_parent',
    });
    await expect(h.service.setParent(b.id, b.id)).rejects.toMatchObject({ code: 'invalid_parent' });
  });
});

describe('status', () => {
  it('moves between todo, in_progress and cancelled with undo', async () => {
    const task = await h.service.createTask({ title: 'x' });
    await h.service.setStatus(task.id, 'in_progress');
    expect((await h.repos.tasks.get(task.id))?.status).toBe('in_progress');
    await h.undo.undo();
    expect((await h.repos.tasks.get(task.id))?.status).toBe('todo');
  });

  it('setting a finished task to cancelled reverts its XP', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.completeTask(task.id);
    await h.service.setStatus(task.id, 'cancelled');
    expect(await totalXp()).toBe(0);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('cancelled');
  });

  it('toggleTask completes, uncompletes and reopens', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.toggleTask(task.id);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('done');
    await h.service.toggleTask(task.id);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('todo');
    await h.service.setStatus(task.id, 'cancelled');
    await h.service.toggleTask(task.id);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('todo');
  });
});

describe('atomicity', () => {
  it('a failure while awarding XP rolls the whole completion back', async () => {
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    h.t.raw.exec(
      `CREATE TRIGGER boom BEFORE INSERT ON xp_events BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
    );
    await expect(h.service.completeTask(task.id)).rejects.toThrow(/disk full/);
    expect((await h.repos.tasks.get(task.id))?.status).toBe('todo');
    expect(h.eventsOf('task.completed')).toHaveLength(0);
  });
});
