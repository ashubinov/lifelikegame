import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { createXpRepo, type XpRepo } from './xpRepo';

let t: TestDb;
let clock: FakeClock;
let repo: XpRepo;

beforeEach(() => {
  t = createTestDb();
  clock = new FakeClock('2026-11-07T10:00:00.000Z');
  repo = createXpRepo(t.db, clock);
});

const add = (amount: number, extra: Partial<Parameters<XpRepo['insert']>[0]> = {}) =>
  repo.insert({
    amount,
    reason: 'task',
    sourceType: 'task',
    sourceId: 't1',
    logicalDate: '2026-11-07',
    ...extra,
  });

describe('ledger totals', () => {
  it('is 0 for an empty ledger', async () => {
    expect(await repo.totalProfileXp()).toBe(0);
  });

  it('sums live profile events only', async () => {
    await add(20);
    await add(15, { sourceId: 't2' });
    await add(50, { skillId: 'skill-1', countsForProfile: false, sourceId: 't2' }); // skill share
    expect(await repo.totalProfileXp()).toBe(35);
  });

  it('profileXpOn returns one logical date', async () => {
    await add(20);
    await add(7, { logicalDate: '2026-11-06', sourceId: 't9' });
    expect(await repo.profileXpOn('2026-11-07')).toBe(20);
    expect(await repo.profileXpOn('2026-11-06')).toBe(7);
    expect(await repo.profileXpOn('2026-11-01')).toBe(0);
  });

  it('profileXpBySource groups live profile XP per source id', async () => {
    await add(20, { sourceId: 'a' });
    await add(5, { sourceId: 'a', reason: 'streak_bonus' });
    await add(10, { sourceId: 'b' });
    const map = await repo.profileXpBySource('task', ['a', 'b', 'c']);
    expect(map.get('a')).toBe(25);
    expect(map.get('b')).toBe(10);
    expect(map.has('c')).toBe(false);
  });
});

describe('reverting', () => {
  it('marks events reverted, removes them from totals and reports the profile XP taken back', async () => {
    await add(20);
    await add(8, { skillId: 'skill-1', countsForProfile: false });
    const taken = await repo.revertBySource('task', 't1');
    expect(taken).toBe(20); // skill shares are not profile XP
    expect(await repo.totalProfileXp()).toBe(0);
    const events = await repo.listForSource('task', 't1');
    expect(events).toHaveLength(2); // never deleted
    expect(events.every((event) => event.revertedAt !== null)).toBe(true);
  });

  it('is idempotent: a second revert changes nothing', async () => {
    await add(20);
    expect(await repo.revertBySource('task', 't1')).toBe(20);
    expect(await repo.revertBySource('task', 't1')).toBe(0);
  });

  it('re-awarding after a revert creates new events without duplicating the old ones', async () => {
    await add(20);
    await repo.revertBySource('task', 't1');
    await add(20);
    expect(await repo.totalProfileXp()).toBe(20);
    expect(await repo.listForSource('task', 't1')).toHaveLength(2);
  });
});

describe('invariants', () => {
  it('refuses to change an event amount (database trigger)', async () => {
    const id = await add(20);
    await expect(
      t.db.execute('UPDATE xp_events SET amount = 999 WHERE id = ?', [id]),
    ).rejects.toThrow(/immutable/);
  });

  it('stores meta as JSON and reads it back', async () => {
    await add(20, { meta: { base: 20, streakDays: 3 } });
    const [event] = await repo.listForSource('task', 't1');
    expect(event?.meta).toEqual({ base: 20, streakDays: 3 });
  });
});

describe('level history', () => {
  it('starts at level 1 and tracks the highest level reached', async () => {
    expect(await repo.highestLevelReached()).toBe(1);
    await repo.recordLevelUp(2, 100);
    await repo.recordLevelUp(3, 360);
    expect(await repo.highestLevelReached()).toBe(3);
  });

  it('keeps rows when XP is later reverted (history is not rewritten)', async () => {
    await add(400);
    await repo.recordLevelUp(3, 400);
    await repo.revertBySource('task', 't1');
    expect(await repo.highestLevelReached()).toBe(3);
    expect(await repo.levelHistory()).toHaveLength(1);
  });
});
