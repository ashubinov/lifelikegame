import { beforeEach, describe, expect, it } from 'vitest';
import { installActivityLog } from '@/services/activityLog';
import { createDayRollover, type DayRollover } from '@/services/dayRollover';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;
let rollover: DayRollover;

function makeRollover(harness: Harness): DayRollover {
  return createDayRollover({
    repos: harness.repos,
    clock: harness.clock,
    getSettings: () => harness.settings,
    timeZone: 'UTC',
    bus: harness.bus,
  });
}

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
  rollover = makeRollover(h);
});

const closures = () => h.repos.closures.list();

describe('DayRollover', () => {
  it('has nothing to close on the very first day', async () => {
    expect(await rollover.check()).toEqual({ closed: [], movedTasks: 0 });
    expect(await closures()).toEqual([]);
  });

  it('closes yesterday after the day-start hour and moves unfinished tasks to today', async () => {
    const task = await h.service.createTask({ title: 'carry me', scheduledDate: '2026-11-07' });
    const done = await h.service.createTask({
      title: 'finished',
      scheduledDate: '2026-11-07',
      difficulty: 'medium',
    });
    await h.service.completeTask(done.id);

    h.clock.setTime('2026-11-08T05:00:00.000Z');
    const report = await rollover.check();

    expect(report.closed).toEqual(['2026-11-07']);
    expect(report.movedTasks).toBe(1);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      scheduledDate: '2026-11-08',
      rolloverCount: 1,
    });
    expect(await h.repos.tasks.get(done.id)).toMatchObject({
      scheduledDate: '2026-11-07',
      status: 'done',
    });
    const [closure] = await closures();
    expect(closure).toMatchObject({ date: '2026-11-07' });
    expect(closure?.summary).toEqual({
      tasksDone: 1,
      xpEarned: 20,
      rolledOver: 1,
      penaltyXp: 0,
      habitsDone: 0,
      habitsFrozen: 0,
      streakFrozen: false,
      freezesEarned: 0,
    });
  });

  it('does not close the day before the day-start hour has passed', async () => {
    await h.service.createTask({ title: 'x', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-08T03:30:00.000Z'); // still the logical 7th
    expect((await rollover.check()).closed).toEqual([]);
    h.clock.setTime('2026-11-08T04:00:00.000Z');
    expect((await rollover.check()).closed).toEqual(['2026-11-07']);
  });

  it('catches up on three missed days at once, carrying a task once per day', async () => {
    const task = await h.service.createTask({ title: 'old', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-10T09:00:00.000Z'); // the app was closed for three days

    const report = await rollover.check();
    expect(report.closed).toEqual(['2026-11-07', '2026-11-08', '2026-11-09']);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      scheduledDate: '2026-11-10',
      rolloverCount: 3,
    });
    expect((await closures()).map((c) => c.date)).toEqual([
      '2026-11-09',
      '2026-11-08',
      '2026-11-07',
    ]);
    expect(h.eventsOf('day.closed')).toHaveLength(3);
  });

  it('is idempotent: running again changes nothing', async () => {
    const task = await h.service.createTask({ title: 'old', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-10T09:00:00.000Z');
    await rollover.check();
    const snapshot = await h.repos.tasks.get(task.id);
    const second = await rollover.check();

    expect(second).toEqual({ closed: [], movedTasks: 0 });
    expect(await h.repos.tasks.get(task.id)).toEqual(snapshot);
    expect(await closures()).toHaveLength(3);
    expect(h.eventsOf('day.closed')).toHaveLength(3);
  });

  it('a fresh controller over the same database also does nothing (state lives in day_closures)', async () => {
    await h.service.createTask({ title: 'x', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-09T09:00:00.000Z');
    await rollover.check();
    expect((await makeRollover(h).check()).closed).toEqual([]);
  });

  it('concurrent checks share one run', async () => {
    await h.service.createTask({ title: 'x', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-09T09:00:00.000Z');
    const [a, b] = await Promise.all([rollover.check(), rollover.check()]);
    expect(a).toBe(b);
    expect(await closures()).toHaveLength(2);
  });

  it('keep_overdue leaves tasks where they are (they become overdue)', async () => {
    h.configure({ 'tasks.rollover': 'keep_overdue' });
    const task = await h.service.createTask({ title: 'x', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-09T09:00:00.000Z');
    const report = await rollover.check();
    expect(report.closed).toHaveLength(2);
    expect(report.movedTasks).toBe(0);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      scheduledDate: '2026-11-07',
      rolloverCount: 0,
    });
  });

  it('never moves finished, cancelled or deleted tasks', async () => {
    const done = await h.service.createTask({ title: 'd', scheduledDate: '2026-11-07' });
    await h.service.completeTask(done.id);
    const cancelled = await h.service.createTask({ title: 'c', scheduledDate: '2026-11-07' });
    await h.service.setStatus(cancelled.id, 'cancelled');
    const deleted = await h.service.createTask({ title: 'x', scheduledDate: '2026-11-07' });
    await h.service.deleteTask(deleted.id);

    h.clock.setTime('2026-11-08T09:00:00.000Z');
    expect((await rollover.check()).movedTasks).toBe(0);
    for (const id of [done.id, cancelled.id, deleted.id]) {
      expect((await h.repos.tasks.get(id))?.scheduledDate).toBe('2026-11-07');
    }
  });

  it('does not touch tasks planned for the future or without a date', async () => {
    const future = await h.service.createTask({ title: 'f', scheduledDate: '2026-11-20' });
    const undated = await h.service.createTask({ title: 'u' });
    h.clock.setTime('2026-11-08T09:00:00.000Z');
    await rollover.check();
    expect((await h.repos.tasks.get(future.id))?.scheduledDate).toBe('2026-11-20');
    expect((await h.repos.tasks.get(undated.id))?.scheduledDate).toBeNull();
  });

  it('a failure while closing a day rolls that day back and can be retried', async () => {
    const task = await h.service.createTask({ title: 'x', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-08T09:00:00.000Z');
    h.t.raw.exec(
      "CREATE TRIGGER boom BEFORE INSERT ON day_closures BEGIN SELECT RAISE(ABORT, 'disk full'); END",
    );
    await expect(rollover.check()).rejects.toThrow(/disk full/);
    expect((await h.repos.tasks.get(task.id))?.scheduledDate).toBe('2026-11-07'); // not half-moved
    h.t.raw.exec('DROP TRIGGER boom');
    expect((await rollover.check()).closed).toEqual(['2026-11-07']);
  });

  it('the carry-over counter reaches the "break it down" threshold after three days', async () => {
    const task = await h.service.createTask({ title: 'stubborn', scheduledDate: '2026-11-07' });
    h.clock.setTime('2026-11-10T09:00:00.000Z');
    await rollover.check();
    expect((await h.repos.tasks.get(task.id))?.rolloverCount).toBeGreaterThanOrEqual(3);
  });
});

describe('goal progress snapshots', () => {
  const snapshots = async () =>
    (await h.repos.activity.list({ type: 'goal.progress_snapshot' })).reverse();

  it('writes one snapshot of the open goals when a day is closed', async () => {
    const goal = await h.goals.createGoal({ title: 'Learn Rust' });
    const done = await h.service.createTask({ title: 'a', goalId: goal.id, difficulty: 'easy' });
    await h.service.createTask({ title: 'b', goalId: goal.id, difficulty: 'easy' });
    await h.service.completeTask(done.id);
    const paused = await h.goals.createGoal({ title: 'Later' });
    await h.goals.setStatus(paused.id, 'paused');
    const finished = await h.goals.createGoal({ title: 'Finished' });
    await h.goals.completeGoal(finished.id);

    h.clock.setTime('2026-11-08T05:00:00.000Z');
    await rollover.check();

    const [entry, ...rest] = await snapshots();
    expect(rest).toEqual([]);
    expect(entry?.logicalDate).toBe('2026-11-07');
    const goals = (entry?.payload as { goals: Record<string, number> }).goals;
    expect(goals[goal.id]).toBe(0.5);
    expect(goals[paused.id]).toBe(0);
    // A completed goal is not "under way".
    expect(goals[finished.id]).toBeUndefined();
  });

  it('after several missed days only the newest closed day gets a snapshot', async () => {
    await h.goals.createGoal({ title: 'Learn Rust' });
    h.clock.setTime('2026-11-10T09:00:00.000Z');
    const report = await rollover.check();
    expect(report.closed).toEqual(['2026-11-07', '2026-11-08', '2026-11-09']);
    expect((await snapshots()).map((entry) => entry.logicalDate)).toEqual(['2026-11-09']);
  });

  it('writes nothing when there are no open goals', async () => {
    h.clock.setTime('2026-11-08T05:00:00.000Z');
    await rollover.check();
    expect(await snapshots()).toEqual([]);
  });

  it('the Stats query reads the snapshots back', async () => {
    const goal = await h.goals.createGoal({ title: 'Learn Rust' });
    h.clock.setTime('2026-11-08T05:00:00.000Z');
    await rollover.check();
    expect(await h.repos.stats.goalSnapshots('2026-11-01', '2026-11-30')).toEqual([
      { date: '2026-11-07', goals: { [goal.id]: 0 } },
    ]);
  });
});

describe('activity log', () => {
  it('records what the user did, in order, with the logical date', async () => {
    const errors: unknown[] = [];
    installActivityLog({
      repos: h.repos,
      bus: h.bus,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
      onError: (error) => errors.push(error),
    });
    const task = await h.service.createTask({ title: 'x', difficulty: 'medium' });
    await h.service.completeTask(task.id);
    h.bus.emit({ type: 'settings.changed', key: 'appearance.mode' }); // noise: not logged
    await new Promise((resolve) => setTimeout(resolve, 20));

    const entries = (await h.repos.activity.list()).reverse();
    expect(entries.map((e) => e.type)).toEqual(['task.created', 'task.completed', 'xp.gained']);
    expect(entries[1]?.payload).toMatchObject({ taskId: task.id, xp: 20 });
    expect(entries.every((e) => e.logicalDate === '2026-11-07')).toBe(true);
    expect(errors).toEqual([]);
  });
});
