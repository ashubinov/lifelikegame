import { describe, expect, it } from 'vitest';
import { computeHabitStreak } from '@/domain/habits/streak';
import { addDays } from '@/domain/time';
import { loadProgress } from '@/features/gamification/progress';
import { createHarness, type Harness } from './utils/harness';

/** Inserts `done` logs for every date in `[from, to]` straight through the repository. */
async function seedDone(h: Harness, habitId: string, from: string, to: string): Promise<void> {
  for (let date = from; date <= to; date = addDays(date, 1)) {
    await h.repos.habits.insertLog({ habitId, date, value: 1, status: 'done' });
  }
}

const tokensOf = async (h: Harness, habitId: string): Promise<number> =>
  (await h.repos.habits.get(habitId))?.freezeTokens ?? -1;

describe('freeze tokens are spent when a streak would break (docs/04-gamification.md §4.3)', () => {
  it('spends one habit token on the first missed day and then lets the streak go', async () => {
    const h = createHarness('2026-11-01T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-28' });
    await h.repos.habits.update(habit.id, { freezeTokens: 1 });
    await seedDone(h, habit.id, '2026-10-29', '2026-11-01');

    h.clock.setTime('2026-11-03T12:00:00.000Z');
    const report = await h.rollover.check();
    expect(report.closed).toEqual(['2026-11-01', '2026-11-02']);

    // 2 Nov was missed: the token turned it into a frozen day.
    expect(await h.repos.habits.getLog(habit.id, '2026-11-02')).toMatchObject({
      status: 'frozen',
      value: 0,
    });
    expect(await tokensOf(h, habit.id)).toBe(0);
    const closure = (await h.repos.closures.list()).find((c) => c.date === '2026-11-02');
    expect(closure?.summary).toMatchObject({ habitsFrozen: 1, streakFrozen: false });

    // 3 Nov is missed too and there is no token left: the streak is over.
    h.clock.setTime('2026-11-04T12:00:00.000Z');
    await h.rollover.check();
    expect(await h.repos.habits.getLog(habit.id, '2026-11-03')).toBeUndefined();
    expect(await tokensOf(h, habit.id)).toBe(0);
  });

  it('a frozen day keeps the streak alive for the XP maths and the UI', async () => {
    const h = createHarness('2026-11-01T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-28' });
    await h.repos.habits.update(habit.id, { freezeTokens: 1 });
    await seedDone(h, habit.id, '2026-10-29', '2026-11-01');
    h.clock.setTime('2026-11-03T12:00:00.000Z');
    await h.rollover.check();
    // Logging today continues the run straight through the frozen 2 Nov.
    await h.habits.logHabit(habit.id, '2026-11-03');
    const logs = (await h.repos.habits.logsByHabit([habit.id])).get(habit.id) ?? new Map();
    const habitNow = await h.repos.habits.get(habit.id);
    if (!habitNow) throw new Error('habit missing');
    expect(
      computeHabitStreak(habitNow, logs, {
        today: '2026-11-03',
        weekStart: 'monday',
        partialKeepsStreak: false,
      }).current,
    ).toBe(6);
  });

  it('does nothing when auto-freeze is off, or when there is no streak to protect', async () => {
    const off = createHarness('2026-11-01T12:00:00.000Z', { 'streak.auto_freeze': false });
    const habit = await off.habits.createHabit({ title: 'Run', startDate: '2026-10-28' });
    await off.repos.habits.update(habit.id, { freezeTokens: 1 });
    await seedDone(off, habit.id, '2026-10-29', '2026-11-01');
    off.clock.setTime('2026-11-03T12:00:00.000Z');
    await off.rollover.check();
    expect(await off.repos.habits.getLog(habit.id, '2026-11-02')).toBeUndefined();
    expect(await tokensOf(off, habit.id)).toBe(1);

    const fresh = createHarness('2026-11-01T12:00:00.000Z');
    const idle = await fresh.habits.createHabit({ title: 'Idle', startDate: '2026-10-28' });
    await fresh.repos.habits.update(idle.id, { freezeTokens: 2 });
    fresh.clock.setTime('2026-11-05T12:00:00.000Z');
    await fresh.rollover.check();
    expect(await tokensOf(fresh, idle.id)).toBe(2); // nothing to lose, nothing spent
  });

  it('is idempotent: closing the same days again changes nothing', async () => {
    const h = createHarness('2026-11-01T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-28' });
    await h.repos.habits.update(habit.id, { freezeTokens: 2 });
    await seedDone(h, habit.id, '2026-10-29', '2026-11-01');
    h.clock.setTime('2026-11-03T12:00:00.000Z');
    await h.rollover.check();
    const before = await tokensOf(h, habit.id);
    expect((await h.rollover.check()).closed).toEqual([]);
    expect(await tokensOf(h, habit.id)).toBe(before);
    expect(await h.repos.habits.listLogs(habit.id)).toHaveLength(5);
  });

  it('catching up several days spends one token per missed day, in order', async () => {
    const h = createHarness('2026-11-01T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-28' });
    await h.repos.habits.update(habit.id, { freezeTokens: 2 });
    await seedDone(h, habit.id, '2026-10-29', '2026-11-01');
    h.clock.setTime('2026-11-05T12:00:00.000Z'); // 2, 3 and 4 Nov missed
    await h.rollover.check();
    const statuses = (await h.repos.habits.listLogs(habit.id, '2026-11-02')).map((l) => [
      l.date,
      l.status,
    ]);
    expect(statuses).toEqual([
      ['2026-11-02', 'frozen'],
      ['2026-11-03', 'frozen'],
    ]);
    expect(await tokensOf(h, habit.id)).toBe(0);
  });

  it('a weekly target is protected on the last day of a short week', async () => {
    const h = createHarness('2026-10-26T12:00:00.000Z');
    const habit = await h.habits.createHabit({
      title: 'Gym',
      startDate: '2026-10-26',
      schedule: { type: 'times_per_week', n: 2 },
    });
    await h.repos.habits.update(habit.id, { freezeTokens: 1 });
    for (const date of ['2026-10-27', '2026-10-29', '2026-11-03']) {
      await h.repos.habits.insertLog({ habitId: habit.id, date, value: 1, status: 'done' });
    }
    h.clock.setTime('2026-11-10T12:00:00.000Z');
    await h.rollover.check();
    // The week of 2 Nov ended with 1 of 2: Sunday 8 Nov got the freeze.
    expect(await h.repos.habits.getLog(habit.id, '2026-11-08')).toMatchObject({ status: 'frozen' });
    expect(await tokensOf(h, habit.id)).toBe(0);
  });
});

describe('freeze tokens are earned', () => {
  it('one habit token per 14 counted days and one global token per 7 active days', async () => {
    const h = createHarness('2026-10-20T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-20' });
    await seedDone(h, habit.id, '2026-10-20', '2026-11-02'); // 14 days
    h.clock.setTime('2026-11-03T12:00:00.000Z');
    await h.rollover.check();

    expect(await tokensOf(h, habit.id)).toBe(1);
    expect((await h.repos.profile.get()).freezeTokens).toBe(2); // day 7 and day 14
    const byDate = new Map((await h.repos.closures.list(30)).map((c) => [c.date, c.summary]));
    expect(byDate.get('2026-10-26')?.freezesEarned).toBe(1); // the 7th day: global
    expect(byDate.get('2026-11-02')?.freezesEarned).toBe(2); // the 14th: global + habit
  });

  it('never holds more than 2 per habit and 3 globally', async () => {
    const h = createHarness('2026-10-01T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-01' });
    await h.repos.habits.update(habit.id, { freezeTokens: 2 });
    await seedDone(h, habit.id, '2026-10-01', '2026-10-29'); // 29 days: 4 global, 2 habit chances
    h.clock.setTime('2026-10-30T12:00:00.000Z');
    await h.rollover.check();
    expect(await tokensOf(h, habit.id)).toBe(2);
    expect((await h.repos.profile.get()).freezeTokens).toBe(3);
  });
});

describe('the global streak and freeze tokens', () => {
  it('a token protects an empty day: the closure says so and the streak carries on', async () => {
    const h = createHarness('2026-10-30T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-30' });
    await h.repos.profile.update({ freezeTokens: 1 });
    await seedDone(h, habit.id, '2026-10-30', '2026-11-01');
    h.clock.setTime('2026-11-03T12:00:00.000Z');
    await h.rollover.check();

    expect(await h.repos.closures.frozenDates()).toEqual(['2026-11-02']);
    expect((await h.repos.profile.get()).freezeTokens).toBe(0);
    const progress = await loadProgress(h.repos, h.settings, '2026-11-03');
    expect(progress.streak.current).toBe(4); // 30, 31, 1, and the frozen 2 Nov
  });

  it('without a token the streak breaks', async () => {
    const h = createHarness('2026-10-30T12:00:00.000Z');
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-30' });
    await seedDone(h, habit.id, '2026-10-30', '2026-11-01');
    h.clock.setTime('2026-11-03T12:00:00.000Z');
    await h.rollover.check();
    expect(await h.repos.closures.frozenDates()).toEqual([]);
    expect((await loadProgress(h.repos, h.settings, '2026-11-03')).streak.current).toBe(0);
  });

  it('the day summary counts the habits done that day', async () => {
    const h = createHarness('2026-11-01T12:00:00.000Z');
    const a = await h.habits.createHabit({ title: 'a', startDate: '2026-11-01' });
    const b = await h.habits.createHabit({ title: 'b', startDate: '2026-11-01' });
    await h.habits.logHabit(a.id, '2026-11-01');
    await h.habits.logHabit(b.id, '2026-11-01');
    h.clock.setTime('2026-11-02T12:00:00.000Z');
    await h.rollover.check();
    expect((await h.repos.closures.list())[0]?.summary).toMatchObject({
      habitsDone: 2,
      xpEarned: 20,
    });
  });
});
