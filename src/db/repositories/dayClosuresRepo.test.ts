import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { createActivityRepo } from './activityRepo';
import { createDayClosuresRepo, type DayClosuresRepo } from './dayClosuresRepo';

let t: TestDb;
let clock: FakeClock;
let repo: DayClosuresRepo;

beforeEach(() => {
  t = createTestDb();
  clock = new FakeClock('2026-11-07T10:00:00.000Z');
  repo = createDayClosuresRepo(t.db, clock);
});

const summary = {
  tasksDone: 3,
  xpEarned: 45,
  rolledOver: 2,
  penaltyXp: 0,
  habitsDone: 0,
  habitsFrozen: 0,
  streakFrozen: false,
  freezesEarned: 0,
};

describe('day closures', () => {
  it('has no last closed date at first', async () => {
    expect(await repo.lastClosedDate()).toBeNull();
    expect(await repo.isClosed('2026-11-06')).toBe(false);
  });

  it('records a closure and finds the latest date', async () => {
    expect(await repo.insert('2026-11-05', summary)).toBe(true);
    expect(await repo.insert('2026-11-06', summary)).toBe(true);
    expect(await repo.lastClosedDate()).toBe('2026-11-06');
    expect(await repo.isClosed('2026-11-05')).toBe(true);
  });

  it('refuses to close a day twice and keeps the first summary', async () => {
    await repo.insert('2026-11-05', summary);
    expect(await repo.insert('2026-11-05', { ...summary, tasksDone: 99 })).toBe(false);
    const [closure] = await repo.list();
    expect(closure?.summary.tasksDone).toBe(3);
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM day_closures').get()).toEqual({ n: 1 });
  });

  it('round-trips the summary and fills the defaults for older rows', async () => {
    t.raw
      .prepare("INSERT INTO day_closures (date, summary) VALUES ('2026-11-01', ?)")
      .run(JSON.stringify({ tasksDone: 1, xpEarned: 10, rolledOver: 0 }));
    const [closure] = await repo.list();
    expect(closure?.summary).toEqual({
      tasksDone: 1,
      xpEarned: 10,
      rolledOver: 0,
      penaltyXp: 0,
      habitsDone: 0,
      habitsFrozen: 0,
      streakFrozen: false,
      freezesEarned: 0,
    });
  });

  it('lists the days a freeze token protected', async () => {
    await repo.insert('2026-11-05', summary);
    await repo.insert('2026-11-06', { ...summary, streakFrozen: true });
    expect(await repo.frozenDates()).toEqual(['2026-11-06']);
  });
});

describe('activity log', () => {
  it('appends events with their logical date and returns them newest first', async () => {
    const activity = createActivityRepo(t.db, clock);
    await activity.append('task.created', { taskId: 'a' }, '2026-11-07');
    clock.advanceMinutes(1);
    await activity.append('task.completed', { taskId: 'a', xp: 10 }, '2026-11-07');
    const all = await activity.list();
    expect(all.map((entry) => entry.type)).toEqual(['task.completed', 'task.created']);
    expect(all[0]?.payload).toEqual({ taskId: 'a', xp: 10 });
    expect(await activity.list({ type: 'task.created' })).toHaveLength(1);
  });
});
