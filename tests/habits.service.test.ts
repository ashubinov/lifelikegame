import { beforeEach, describe, expect, it } from 'vitest';
import { loadProgress } from '@/features/gamification/progress';
import { HabitError } from '@/features/habits/service';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

// Today is Saturday 2026-11-07 (logical date; the harness runs in UTC with a 04:00 day start).
beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

const totalXp = (): Promise<number> => h.repos.xp.totalProfileXp();
const liveEvents = async (logId: string) =>
  (await h.repos.xp.listForSource('habit_log', logId)).filter((event) => event.revertedAt === null);

async function make(extra: Partial<Parameters<Harness['habits']['createHabit']>[0]> = {}) {
  return h.habits.createHabit({ title: 'Run', startDate: '2026-11-01', ...extra });
}

describe('creating and editing habits', () => {
  it('creates a daily boolean habit starting today with the default difficulty', async () => {
    const habit = await h.habits.createHabit({ title: '  Stretch  ' });
    expect(habit).toMatchObject({
      title: 'Stretch',
      kind: 'boolean',
      targetValue: 1,
      schedule: { type: 'daily' },
      difficulty: 'easy',
      startDate: '2026-11-07',
      freezeTokens: 0,
      archivedAt: null,
    });
    expect(h.eventsOf('habit.created')).toHaveLength(1);
  });

  it('forces a boolean habit to a target of 1 and keeps the target of counted habits', async () => {
    const boolean = await h.habits.createHabit({ title: 'a', kind: 'boolean', targetValue: 5 });
    const count = await h.habits.createHabit({ title: 'b', kind: 'count', targetValue: 8 });
    expect(boolean.targetValue).toBe(1);
    expect(count.targetValue).toBe(8);
  });

  it('appends new habits at the end and rejects an unknown goal', async () => {
    const a = await h.habits.createHabit({ title: 'a' });
    const b = await h.habits.createHabit({ title: 'b' });
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    await expect(h.habits.createHabit({ title: 'c', goalId: 'missing' })).rejects.toMatchObject({
      code: 'goal_not_found',
    });
  });

  it('can be undone and redone', async () => {
    const habit = await h.habits.createHabit({ title: 'Oops' });
    await h.undo.undo();
    expect(await h.repos.habits.list()).toEqual([]);
    await h.undo.redo();
    expect((await h.repos.habits.list()).map((x) => x.id)).toEqual([habit.id]);
  });

  it('edits fields with undo, and re-derives log statuses when the target changes', async () => {
    const habit = await make({ title: 'Water', kind: 'count', targetValue: 8 });
    await h.habits.logHabit(habit.id, '2026-11-07', { value: 4 });
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.status).toBe('partial');

    await h.habits.updateHabit(habit.id, { targetValue: 4, title: 'Water!' });
    expect((await h.repos.habits.get(habit.id))?.title).toBe('Water!');
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.status).toBe('done');

    await h.undo.undo();
    expect(await h.repos.habits.get(habit.id)).toMatchObject({ title: 'Water', targetValue: 8 });
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.status).toBe('partial');
    await h.undo.redo();
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.status).toBe('done');
  });

  it('turning a habit into a boolean one resets its target', async () => {
    const habit = await make({ title: 'Read', kind: 'duration', targetValue: 30 });
    await h.habits.updateHabit(habit.id, { kind: 'boolean' });
    expect(await h.repos.habits.get(habit.id)).toMatchObject({ kind: 'boolean', targetValue: 1 });
  });

  it('archives and restores a habit, hides archived ones and refuses to log them', async () => {
    const habit = await make();
    await h.habits.archiveHabit(habit.id);
    expect(await h.repos.habits.list()).toEqual([]);
    expect(await h.repos.habits.list({ includeArchived: true })).toHaveLength(1);
    await expect(h.habits.logHabit(habit.id, '2026-11-07')).rejects.toMatchObject({
      code: 'archived',
    });
    await h.undo.undo();
    expect(await h.repos.habits.list()).toHaveLength(1);
  });

  it('deletes softly and brings it back with undo', async () => {
    const habit = await make();
    await h.habits.deleteHabit(habit.id);
    expect(await h.repos.habits.list()).toEqual([]);
    await h.undo.undo();
    expect(await h.repos.habits.list()).toHaveLength(1);
  });

  it('reorders habits', async () => {
    const a = await h.habits.createHabit({ title: 'a' });
    const b = await h.habits.createHabit({ title: 'b' });
    const c = await h.habits.createHabit({ title: 'c' });
    const items = [a, b, c].map((x) => ({ id: x.id, sortOrder: x.sortOrder }));
    await h.habits.reorderHabit(items, c.id, 0);
    expect((await h.repos.habits.list()).map((x) => x.title)).toEqual(['c', 'a', 'b']);
    await h.undo.undo();
    expect((await h.repos.habits.list()).map((x) => x.title)).toEqual(['a', 'b', 'c']);
  });
});

describe('logging a boolean habit (docs/04-gamification.md §1.3)', () => {
  it('writes one log and one ledger event worth the difficulty base', async () => {
    const habit = await make({ title: 'Run', difficulty: 'medium' });
    const result = await h.habits.logHabit(habit.id, '2026-11-07');
    expect(result).toMatchObject({ changed: true, xp: 20, totalXp: 20 });
    expect(result.log).toMatchObject({ status: 'done', value: 1, date: '2026-11-07' });

    const events = await liveEvents(result.log?.id ?? '');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ amount: 20, reason: 'habit', sourceType: 'habit_log' });
    expect(events[0]?.meta).toMatchObject({ base: 20, share: 1, habitId: habit.id });
    expect(h.eventsOf('habit.logged')[0]).toMatchObject({ status: 'done', xp: 20, bonusXp: 0 });
    expect(h.eventsOf('xp.gained')[0]).toMatchObject({ amount: 20, reason: 'habit' });
  });

  it('logging again changes nothing', async () => {
    const habit = await make();
    await h.habits.logHabit(habit.id, '2026-11-07');
    const again = await h.habits.logHabit(habit.id, '2026-11-07');
    expect(again.changed).toBe(false);
    expect(await totalXp()).toBe(10);
  });

  it('clearing takes the XP back; logging again gives the same amount without duplicates', async () => {
    const habit = await make();
    const first = await h.habits.logHabit(habit.id, '2026-11-07');
    expect(await totalXp()).toBe(10);

    const cleared = await h.habits.clearLog(habit.id, '2026-11-07');
    expect(cleared).toMatchObject({ changed: true, xpReverted: 10, log: null });
    expect(await totalXp()).toBe(0);
    expect(await h.repos.habits.getLog(habit.id, '2026-11-07')).toBeUndefined();

    const second = await h.habits.logHabit(habit.id, '2026-11-07');
    expect(second.xp).toBe(first.xp);
    expect(await totalXp()).toBe(10);
    expect(h.eventsOf('habit.log_cleared')).toHaveLength(1);
  });

  it('toggle ticks and un-ticks', async () => {
    const habit = await make();
    await h.habits.toggleHabit(habit.id, '2026-11-07');
    expect(await totalXp()).toBe(10);
    await h.habits.toggleHabit(habit.id, '2026-11-07');
    expect(await totalXp()).toBe(0);
  });

  it('undo and redo take the log and its XP back and forth', async () => {
    const habit = await make();
    await h.habits.logHabit(habit.id, '2026-11-07');
    await h.undo.undo();
    expect(await totalXp()).toBe(0);
    expect(await h.repos.habits.getLog(habit.id, '2026-11-07')).toBeUndefined();
    await h.undo.redo();
    expect(await totalXp()).toBe(10);
    // …and undoing a clear brings the log back.
    await h.habits.clearLog(habit.id, '2026-11-07');
    await h.undo.undo();
    expect(await totalXp()).toBe(10);
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.status).toBe('done');
  });

  it('applies the global streak multiplier from earlier active days', async () => {
    const habit = await make({ difficulty: 'medium' });
    await h.habits.logHabit(habit.id, '2026-11-05');
    await h.habits.logHabit(habit.id, '2026-11-06');
    const today = await h.habits.logHabit(habit.id, '2026-11-07');
    // Two active days before 7 Nov → ×1.01 on 20 XP rounds to 20.
    expect(today.xp).toBe(20);
    expect((await loadProgress(h.repos, h.settings, '2026-11-07')).streak.current).toBe(3);
  });

  it('habit logs and task completions share one active-day streak', async () => {
    const habit = await make();
    await h.habits.logHabit(habit.id, '2026-11-06');
    const task = await h.service.createTask({ title: 'x' });
    await h.service.completeTask(task.id);
    const progress = await loadProgress(h.repos, h.settings, '2026-11-07');
    expect(progress.streak).toMatchObject({ current: 2, activeToday: true });
    expect((await h.repos.profile.get()).bestStreak).toBe(2);
  });

  it('announces a level-up when habit XP crosses a threshold', async () => {
    const a = await make({ title: 'a', difficulty: 'epic' });
    const b = await make({ title: 'b', difficulty: 'epic' });
    await h.habits.logHabit(a.id, '2026-11-07');
    expect(h.eventsOf('level.up')).toHaveLength(0);
    await h.habits.logHabit(b.id, '2026-11-07'); // 160 XP ≥ 100
    expect(h.eventsOf('level.up')).toHaveLength(1);
    expect(h.eventsOf('level.up')[0]).toMatchObject({ from: 1, to: 2 });
  });
});

describe('where and when a day may be logged', () => {
  it('allows the backfill window but not further back or ahead', async () => {
    const habit = await make({ startDate: '2026-10-01' });
    await expect(h.habits.logHabit(habit.id, '2026-10-31')).resolves.toMatchObject({
      changed: true,
    });
    await expect(h.habits.logHabit(habit.id, '2026-10-30')).rejects.toMatchObject({
      code: 'out_of_range',
    });
    await expect(h.habits.logHabit(habit.id, '2026-11-08')).rejects.toMatchObject({
      code: 'out_of_range',
    });
    h.configure({ 'habits.backfill_days': 0 });
    await expect(h.habits.logHabit(habit.id, '2026-11-06')).rejects.toMatchObject({
      code: 'out_of_range',
    });
  });

  it('refuses days before the start date and days the schedule skips', async () => {
    const habit = await make({ startDate: '2026-11-05' });
    await expect(h.habits.logHabit(habit.id, '2026-11-04')).rejects.toMatchObject({
      code: 'before_start',
    });
    const work = await make({
      title: 'Work',
      schedule: { type: 'weekdays', days: [1, 2, 3, 4, 5] },
    });
    // 7 Nov 2026 is a Saturday.
    await expect(h.habits.logHabit(work.id, '2026-11-07')).rejects.toBeInstanceOf(HabitError);
    await expect(h.habits.logHabit(work.id, '2026-11-06')).resolves.toMatchObject({
      changed: true,
    });
  });

  it('times-per-week habits accept any day', async () => {
    const habit = await make({ schedule: { type: 'times_per_week', n: 3 } });
    await expect(h.habits.logHabit(habit.id, '2026-11-07')).resolves.toMatchObject({
      changed: true,
    });
  });
});

describe('count and duration habits', () => {
  it('earns XP in proportion to the share of the target and tops up to the full amount', async () => {
    const habit = await make({
      title: 'Water',
      kind: 'count',
      targetValue: 8,
      difficulty: 'medium',
    });
    const half = await h.habits.logHabit(habit.id, '2026-11-07', { value: 4 });
    expect(half.log).toMatchObject({ status: 'partial', value: 4 });
    expect(half.xp).toBe(10);
    expect(await totalXp()).toBe(10);

    const full = await h.habits.logHabit(habit.id, '2026-11-07', { value: 8 });
    expect(full.log?.status).toBe('done');
    expect(full.xpReverted).toBe(10);
    expect(await totalXp()).toBe(20); // the half was taken back, the full amount granted

    const more = await h.habits.logHabit(habit.id, '2026-11-07', { value: 30 });
    expect(await totalXp()).toBe(20); // capped at the target
    expect(more.log?.value).toBe(30);
  });

  it('the stepper adds to the logged amount and clears the day at zero', async () => {
    const habit = await make({ kind: 'duration', targetValue: 30 });
    await h.habits.addToHabit(habit.id, '2026-11-07', 10);
    await h.habits.addToHabit(habit.id, '2026-11-07', 10);
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.value).toBe(20);
    await h.habits.addToHabit(habit.id, '2026-11-07', -20);
    expect(await h.repos.habits.getLog(habit.id, '2026-11-07')).toBeUndefined();
    expect(await totalXp()).toBe(0);
  });

  it('a value of zero clears the log', async () => {
    const habit = await make({ kind: 'count', targetValue: 8 });
    await h.habits.logHabit(habit.id, '2026-11-07', { value: 3 });
    await h.habits.logHabit(habit.id, '2026-11-07', { value: 0 });
    expect(await h.repos.habits.getLog(habit.id, '2026-11-07')).toBeUndefined();
  });
});

describe('skipping, notes and frozen days', () => {
  it('a skipped day earns nothing and can be replaced by a real log', async () => {
    const habit = await make();
    const skipped = await h.habits.logHabit(habit.id, '2026-11-06', { skip: true });
    expect(skipped).toMatchObject({ xp: 0, log: { status: 'skipped', value: 0 } });
    expect(await totalXp()).toBe(0);
    await h.habits.logHabit(habit.id, '2026-11-06');
    expect((await h.repos.habits.getLog(habit.id, '2026-11-06'))?.status).toBe('done');
    expect(await totalXp()).toBe(10);
  });

  it('keeps the note of a log across value changes and edits it with undo', async () => {
    const habit = await make({ kind: 'count', targetValue: 8 });
    await h.habits.logHabit(habit.id, '2026-11-07', { value: 3, note: 'slow start' });
    await h.habits.logHabit(habit.id, '2026-11-07', { value: 8 });
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.note).toBe('slow start');
    await h.habits.setLogNote(habit.id, '2026-11-07', 'better');
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.note).toBe('better');
    await h.undo.undo();
    expect((await h.repos.habits.getLog(habit.id, '2026-11-07'))?.note).toBe('slow start');
  });

  it('a frozen day is protected from edits', async () => {
    const habit = await make();
    await h.repos.habits.insertLog({
      habitId: habit.id,
      date: '2026-11-06',
      value: 0,
      status: 'frozen',
    });
    await expect(h.habits.logHabit(habit.id, '2026-11-06')).rejects.toMatchObject({
      code: 'frozen',
    });
    await expect(h.habits.clearLog(habit.id, '2026-11-06')).rejects.toMatchObject({
      code: 'frozen',
    });
  });
});

describe('streak milestones (7 / 30 / 100 / 365)', () => {
  async function logDays(habitId: string, from: number, to: number): Promise<void> {
    for (let day = from; day <= to; day += 1) {
      await h.habits.logHabit(habitId, `2026-11-${String(day).padStart(2, '0')}`);
    }
  }

  it('pays +50 XP once, on the log that completes seven in a row', async () => {
    const habit = await make();
    await logDays(habit.id, 1, 6);
    expect(h.eventsOf('habit.logged').every((e) => e.bonusXp === 0)).toBe(true);

    const seventh = await h.habits.logHabit(habit.id, '2026-11-07');
    expect(seventh).toMatchObject({ bonusXp: 50, milestone: 7, xp: 60 });
    const bonus = (await liveEvents(seventh.log?.id ?? '')).find(
      (e) => e.reason === 'streak_bonus',
    );
    expect(bonus).toMatchObject({ amount: 50, sourceType: 'habit_log' });
    expect(bonus?.meta).toMatchObject({ streak: 7, unit: 'days' });
    expect(await totalXp()).toBe(7 * 10 + 50);
  });

  it('taking the seventh log back takes the bonus back, and re-logging pays it once more', async () => {
    const habit = await make();
    await logDays(habit.id, 1, 7);
    await h.habits.clearLog(habit.id, '2026-11-07');
    expect(await totalXp()).toBe(60);
    await h.habits.logHabit(habit.id, '2026-11-07');
    expect(await totalXp()).toBe(120);
    // Re-saving an already counted day pays nothing extra.
    await h.habits.logHabit(habit.id, '2026-11-07', { note: 'again' });
    expect(await totalXp()).toBe(120);
  });

  it('a backfilled log does not trigger the bonus unless the streak really reaches it', async () => {
    const habit = await make();
    await logDays(habit.id, 2, 7); // six in a row, ending today
    expect(await totalXp()).toBe(60);
    await h.habits.logHabit(habit.id, '2026-11-01'); // fills the gap: run ending 1 Nov is just 1
    expect(await totalXp()).toBe(70);
    expect(h.eventsOf('habit.logged').some((e) => e.bonusXp > 0)).toBe(false);
  });

  it('weekly targets reach milestones in weeks, on the log that meets the week', async () => {
    h.configure({ 'habits.backfill_days': 60 });
    const habit = await make({
      startDate: '2026-09-21',
      schedule: { type: 'times_per_week', n: 1 },
    });
    // Six earlier weeks (Mondays 21 Sep … 26 Oct), one log each.
    const mondays = [
      '2026-09-21',
      '2026-09-28',
      '2026-10-05',
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
    ];
    for (const date of mondays) await h.habits.logHabit(habit.id, date);
    expect(h.eventsOf('habit.logged').every((e) => e.bonusXp === 0)).toBe(true);
    const seventh = await h.habits.logHabit(habit.id, '2026-11-02');
    expect(seventh).toMatchObject({ bonusXp: 50, milestone: 7 });
    // A second log in the same week does not pay again.
    const extra = await h.habits.logHabit(habit.id, '2026-11-03');
    expect(extra.bonusXp).toBe(0);
  });

  it('a partial only keeps the run when the setting is on', async () => {
    h.configure({ 'habits.partial_keeps_streak': true });
    const habit = await make({ kind: 'count', targetValue: 8 });
    for (let day = 1; day <= 6; day += 1) {
      await h.habits.logHabit(habit.id, `2026-11-0${String(day)}`, { value: 8 });
    }
    const seventh = await h.habits.logHabit(habit.id, '2026-11-07', { value: 4 });
    expect(seventh.log?.status).toBe('partial');
    expect(seventh.milestone).toBe(7);
  });
});
