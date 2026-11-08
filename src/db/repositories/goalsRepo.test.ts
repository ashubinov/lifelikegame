import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { createGoalsRepo, type GoalsRepo } from './goalsRepo';
import { createTasksRepo, type TasksRepo } from './tasksRepo';
import { createXpRepo, type XpRepo } from './xpRepo';

let t: TestDb;
let clock: FakeClock;
let goals: GoalsRepo;
let tasks: TasksRepo;
let xp: XpRepo;

beforeEach(() => {
  t = createTestDb();
  clock = new FakeClock('2026-11-07T10:00:00.000Z');
  goals = createGoalsRepo(t.db, clock);
  tasks = createTasksRepo(t.db, clock);
  xp = createXpRepo(t.db, clock);
});

describe('goals', () => {
  it('stores defaults and reads the goal back', async () => {
    const id = await goals.insert({ title: 'Learn Rust', sortOrder: 1 });
    expect(await goals.get(id)).toMatchObject({
      id,
      title: 'Learn Rust',
      status: 'active',
      priority: 1,
      size: 'medium',
      progressMode: 'tasks',
      includeSubgoals: false,
      source: 'user',
      parentGoalId: null,
      areaId: null,
      completedAt: null,
      deletedAt: null,
      createdAt: '2026-11-07T10:00:00.000Z',
    });
    expect(await goals.get('nope')).toBeUndefined();
  });

  it('keeps every provided field', async () => {
    const id = await goals.insert({
      title: 'Run 100 km',
      description: 'd',
      why: 'health',
      priority: 3,
      size: 'epic',
      progressMode: 'metric',
      metricUnit: 'km',
      metricStart: 0,
      metricTarget: 100,
      metricCurrent: 12.5,
      includeSubgoals: true,
      startDate: '2026-11-01',
      targetDate: '2026-12-31',
      color: '#6b8afd',
      icon: 'target',
      source: 'ai',
      proposalId: 'p1',
      sortOrder: 4,
    });
    expect(await goals.get(id)).toMatchObject({
      why: 'health',
      priority: 3,
      size: 'epic',
      progressMode: 'metric',
      metricUnit: 'km',
      metricCurrent: 12.5,
      includeSubgoals: true,
      targetDate: '2026-12-31',
      source: 'ai',
      proposalId: 'p1',
      sortOrder: 4,
    });
  });

  it('updates only the given fields and bumps updated_at', async () => {
    const id = await goals.insert({ title: 'A', why: 'because', sortOrder: 1 });
    clock.advanceMs(60_000);
    await goals.update(id, { title: 'B', status: 'paused', includeSubgoals: true });
    const goal = await goals.get(id);
    expect(goal).toMatchObject({
      title: 'B',
      status: 'paused',
      why: 'because',
      includeSubgoals: true,
    });
    expect(goal?.updatedAt).toBe('2026-11-07T10:01:00.000Z');
    await goals.update(id, {}); // nothing to write, nothing breaks
    await goals.update(id, { why: null });
    expect((await goals.get(id))?.why).toBeNull();
  });

  it('hides soft-deleted goals from lists but still finds them by id; restore brings them back', async () => {
    const a = await goals.insert({ title: 'A', sortOrder: 2 });
    const b = await goals.insert({ title: 'B', sortOrder: 1 });
    expect((await goals.listLive()).map((g) => g.id)).toEqual([b, a]);
    await goals.softDelete(a);
    expect((await goals.listLive()).map((g) => g.id)).toEqual([b]);
    expect((await goals.get(a))?.deletedAt).not.toBeNull();
    await goals.restore(a);
    expect((await goals.listLive()).map((g) => g.id)).toEqual([b, a]);
  });

  it('lists direct children and finds the largest sort order', async () => {
    expect(await goals.maxSortOrder()).toBeNull();
    const parent = await goals.insert({ title: 'P', sortOrder: 1 });
    const child = await goals.insert({ title: 'C', parentGoalId: parent, sortOrder: 5 });
    await goals.insert({ title: 'Other', sortOrder: 3 });
    expect((await goals.listChildren(parent)).map((g) => g.id)).toEqual([child]);
    expect(await goals.maxSortOrder()).toBe(5);
  });

  it('refuses invalid enum values at the database boundary', async () => {
    const id = await goals.insert({ title: 'A', sortOrder: 1 });
    t.raw.prepare("UPDATE goals SET status = 'bogus' WHERE id = ?").run(id);
    await expect(goals.get(id)).rejects.toThrow(/validation/);
  });
});

describe('milestones', () => {
  it('stores, orders and soft-deletes milestones of live goals', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    const second = await goals.insertMilestone({ goalId: g, title: 'second', sortOrder: 2 });
    const first = await goals.insertMilestone({
      goalId: g,
      title: 'first',
      sortOrder: 1,
      dueDate: '2026-12-01',
      xpReward: 40,
    });
    expect((await goals.listMilestones(g)).map((m) => m.id)).toEqual([first, second]);
    expect(await goals.getMilestone(first)).toMatchObject({
      status: 'open',
      dueDate: '2026-12-01',
      xpReward: 40,
      completedAt: null,
    });
    expect(await goals.maxMilestoneSortOrder(g)).toBe(2);

    await goals.updateMilestone(first, { status: 'done', completedAt: '2026-11-07T10:00:00.000Z' });
    expect((await goals.getMilestone(first))?.status).toBe('done');

    await goals.softDeleteMilestone(second);
    expect((await goals.listMilestones(g)).map((m) => m.id)).toEqual([first]);
    await goals.restoreMilestone(second);
    expect(await goals.listMilestones(g)).toHaveLength(2);
  });

  it('lists milestones of live goals only', async () => {
    const live = await goals.insert({ title: 'live', sortOrder: 1 });
    const gone = await goals.insert({ title: 'gone', sortOrder: 2 });
    await goals.insertMilestone({ goalId: live, title: 'a', sortOrder: 1 });
    await goals.insertMilestone({ goalId: gone, title: 'b', sortOrder: 1 });
    await goals.softDelete(gone);
    expect((await goals.listAllMilestones()).map((m) => m.title)).toEqual(['a']);
  });

  it('knows nothing about the highest order of an empty goal', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    expect(await goals.maxMilestoneSortOrder(g)).toBeNull();
  });
});

describe('metric logs', () => {
  it('lists logs oldest first and finds the latest value', async () => {
    const g = await goals.insert({ title: 'G', progressMode: 'metric', sortOrder: 1 });
    expect(await goals.latestMetricValue(g)).toBeNull();
    const first = await goals.insertMetricLog(g, 5, null);
    clock.advanceMs(1000);
    const second = await goals.insertMetricLog(g, 9, 'after the long run');
    expect((await goals.listMetricLogs(g)).map((l) => [l.id, l.value])).toEqual([
      [first, 5],
      [second, 9],
    ]);
    expect(await goals.latestMetricValue(g)).toBe(9);
    expect((await goals.getMetricLog(second))?.note).toBe('after the long run');
    await goals.deleteMetricLog(second);
    expect(await goals.latestMetricValue(g)).toBe(5);
  });
});

describe('task links', () => {
  it('reads and rewrites the links of a goal’s tasks (used to delete and undo)', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    const m = await goals.insertMilestone({ goalId: g, title: 'M', sortOrder: 1 });
    const t1 = await tasks.insert({ title: 'one', goalId: g, milestoneId: m, sortOrder: 1 });
    const t2 = await tasks.insert({ title: 'two', goalId: g, sortOrder: 2 });
    await tasks.insert({ title: 'free', sortOrder: 3 });

    const links = await goals.linkedTasks(g);
    expect(links.map((l) => [l.id, l.milestoneId]).sort()).toEqual(
      [
        [t1, m],
        [t2, null],
      ].sort(),
    );
    expect((await goals.milestoneTasks(m)).map((l) => l.id)).toEqual([t1]);

    await goals.setTaskLinks(links.map((l) => ({ id: l.id, goalId: null, milestoneId: null })));
    expect(await goals.linkedTasks(g)).toEqual([]);
    await goals.setTaskLinks(links);
    expect(await goals.linkedTasks(g)).toHaveLength(2);
  });

  it('lists a goal’s open and done tasks but not cancelled or deleted ones', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    const open = await tasks.insert({ title: 'open', goalId: g, sortOrder: 1 });
    const done = await tasks.insert({ title: 'done', goalId: g, sortOrder: 2 });
    const cancelled = await tasks.insert({ title: 'cancelled', goalId: g, sortOrder: 3 });
    const deleted = await tasks.insert({ title: 'deleted', goalId: g, sortOrder: 4 });
    await tasks.insert({ title: 'sub', goalId: g, parentTaskId: open, sortOrder: 5 });
    await tasks.update(done, { status: 'done' });
    await tasks.update(cancelled, { status: 'cancelled' });
    await tasks.softDelete(deleted);

    const list = await tasks.listForGoal(g);
    expect(list.map((task) => task.id)).toEqual([open, done]);
    expect(list[0]?.children.map((child) => child.title)).toEqual(['sub']);
  });
});

describe('statistics', () => {
  it('counts top-level, non-cancelled tasks per goal, milestone, state and difficulty', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    const m = await goals.insertMilestone({ goalId: g, title: 'M', sortOrder: 1 });
    await tasks.insert({ title: 'a', goalId: g, milestoneId: m, difficulty: 'hard', sortOrder: 1 });
    const b = await tasks.insert({
      title: 'b',
      goalId: g,
      milestoneId: m,
      difficulty: 'hard',
      sortOrder: 2,
    });
    await tasks.insert({ title: 'c', goalId: g, difficulty: 'easy', sortOrder: 3 });
    const cancelled = await tasks.insert({ title: 'x', goalId: g, sortOrder: 4 });
    const sub = await tasks.insert({ title: 'sub', goalId: g, parentTaskId: b, sortOrder: 5 });
    const gone = await tasks.insert({ title: 'gone', goalId: g, sortOrder: 6 });
    await tasks.update(b, { status: 'done' });
    await tasks.update(cancelled, { status: 'cancelled' });
    await tasks.update(sub, { status: 'done' });
    await tasks.softDelete(gone);
    await tasks.insert({ title: 'no goal', sortOrder: 7 });

    const rows = await goals.taskStatRows();
    const key = (r: (typeof rows)[number]): string =>
      `${r.milestoneId === m ? 'm' : '-'}|${r.done ? 'done' : 'open'}|${r.difficulty}|${String(r.count)}`;
    expect(rows.map(key).sort()).toEqual(['-|open|easy|1', 'm|done|hard|1', 'm|open|hard|1']);
  });

  it('counts open tasks planned for today and for the rest of the week', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    await tasks.insert({ title: '1', goalId: g, scheduledDate: '2026-11-07', sortOrder: 1 });
    await tasks.insert({ title: '2', goalId: g, scheduledDate: '2026-11-07', sortOrder: 2 });
    await tasks.insert({ title: '3', goalId: g, scheduledDate: '2026-11-09', sortOrder: 3 });
    await tasks.insert({ title: 'later', goalId: g, scheduledDate: '2026-11-20', sortOrder: 4 });
    await tasks.insert({ title: 'past', goalId: g, scheduledDate: '2026-11-01', sortOrder: 5 });
    const doneId = await tasks.insert({
      title: 'd',
      goalId: g,
      scheduledDate: '2026-11-07',
      sortOrder: 6,
    });
    await tasks.update(doneId, { status: 'done' });

    expect(await goals.plannedRows('2026-11-07', '2026-11-09')).toEqual([
      { goalId: g, today: 2, week: 3 },
    ]);
  });

  it('sums XP and finished tasks per date for the goal’s Stats tab', async () => {
    const g = await goals.insert({ title: 'G', sortOrder: 1 });
    const other = await goals.insert({ title: 'Other', sortOrder: 2 });
    const m = await goals.insertMilestone({ goalId: g, title: 'M', sortOrder: 1 });
    const t1 = await tasks.insert({ title: 't1', goalId: g, sortOrder: 1 });
    const t2 = await tasks.insert({ title: 't2', goalId: g, sortOrder: 2 });
    const t3 = await tasks.insert({ title: 't3', goalId: other, sortOrder: 3 });
    for (const [id, date] of [
      [t1, '2026-11-05'],
      [t2, '2026-11-05'],
      [t3, '2026-11-05'],
    ] as const) {
      await tasks.update(id, {
        status: 'done',
        completedDate: date,
        completedAt: `${date}T09:00:00.000Z`,
      });
    }
    await xp.insert({
      amount: 10,
      reason: 'task',
      sourceType: 'task',
      sourceId: t1,
      logicalDate: '2026-11-05',
    });
    await xp.insert({
      amount: 20,
      reason: 'task',
      sourceType: 'task',
      sourceId: t2,
      logicalDate: '2026-11-05',
    });
    await xp.insert({
      amount: 99,
      reason: 'task',
      sourceType: 'task',
      sourceId: t3,
      logicalDate: '2026-11-05',
    });
    await xp.insert({
      amount: 75,
      reason: 'milestone',
      sourceType: 'milestone',
      sourceId: m,
      logicalDate: '2026-11-06',
    });
    await xp.insert({
      amount: 250,
      reason: 'goal',
      sourceType: 'goal',
      sourceId: g,
      logicalDate: '2026-11-07',
    });
    const reverted = await xp.insert({
      amount: 5,
      reason: 'task',
      sourceType: 'task',
      sourceId: t1,
      logicalDate: '2026-11-05',
    });
    t.raw
      .prepare('UPDATE xp_events SET reverted_at = ? WHERE id = ?')
      .run('2026-11-07T00:00:00.000Z', reverted);

    expect(await goals.xpByDate(g)).toEqual([
      { date: '2026-11-05', amount: 30 },
      { date: '2026-11-06', amount: 75 },
      { date: '2026-11-07', amount: 250 },
    ]);
    expect(await goals.doneCountsByDate(g)).toEqual([{ date: '2026-11-05', amount: 2 }]);
  });
});
