import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z', { 'gamification.penalty_mode': 'hard' });
});

const profileXp = () => h.repos.xp.totalProfileXp();

describe('penalties at day close (hard mode)', () => {
  it('takes 50 % of an overdue task, then 10 % a day, capped at its base, idempotently', async () => {
    // Some XP first, so the balance can pay.
    const earner = await h.service.createTask({ title: 'earn', difficulty: 'epic' });
    await h.service.completeTask(earner.id);
    const start = await profileXp();

    await h.service.createTask({ title: 'late', difficulty: 'medium', dueDate: '2026-11-07' });
    h.clock.setTime('2026-11-09T05:00:00.000Z'); // closes 7 and 8 Nov
    await h.rollover.check();
    // 7 Nov is the deadline itself (nothing), 8 Nov is the first day late: 50 % of 20.
    expect(await profileXp()).toBe(start - 10);
    const closures = await h.repos.closures.list();
    expect(closures.find((c) => c.date === '2026-11-08')?.summary).toMatchObject({
      penaltyXp: 10,
      penalties: { overdueTasks: 1, overdueXp: 10 },
    });

    // Running again closes nothing new.
    await h.rollover.check();
    expect(await profileXp()).toBe(start - 10);

    h.clock.setTime('2026-11-30T05:00:00.000Z');
    await h.rollover.check();
    expect(await profileXp()).toBe(start - 20); // capped at −100 % of base
  });

  it('never pushes the profile total below zero', async () => {
    await h.service.createTask({ title: 'late', difficulty: 'epic', dueDate: '2026-11-07' });
    h.clock.setTime('2026-11-12T05:00:00.000Z');
    await h.rollover.check();
    expect(await profileXp()).toBe(0);
  });

  it('un-checking a task that was penalised keeps the penalty', async () => {
    const earner = await h.service.createTask({ title: 'earn', difficulty: 'epic' });
    await h.service.completeTask(earner.id);
    const late = await h.service.createTask({
      title: 'late',
      difficulty: 'easy',
      dueDate: '2026-11-07',
    });
    h.clock.setTime('2026-11-09T05:00:00.000Z');
    await h.rollover.check();
    const afterPenalty = await profileXp();
    await h.service.completeTask(late.id);
    await h.service.uncompleteTask(late.id);
    expect(await profileXp()).toBe(afterPenalty);
  });

  it('charges a missed habit day and gives it back when the day is backfilled', async () => {
    const earner = await h.service.createTask({ title: 'earn', difficulty: 'epic' });
    await h.service.completeTask(earner.id);
    const habit = await h.habits.createHabit({
      title: 'Run',
      startDate: '2026-11-07',
      difficulty: 'easy',
    });
    await h.habits.logHabit(habit.id, '2026-11-07');
    const before = await profileXp();

    h.clock.setTime('2026-11-09T05:00:00.000Z'); // closes 7 (logged) and 8 (missed)
    await h.rollover.check();
    expect(await profileXp()).toBe(before - 5);

    const beforeBackfill = await profileXp();
    await h.habits.logHabit(habit.id, '2026-11-08');
    // The penalty is reverted (+5) on top of the log's own XP.
    expect(await profileXp()).toBeGreaterThanOrEqual(beforeBackfill + 5);
    const penalties = await h.repos.xp.listForSource('habit_penalty', `${habit.id}@2026-11-08`);
    expect(penalties).toHaveLength(1);
    expect(penalties[0]?.revertedAt).not.toBeNull();
  });

  it('soft mode takes nothing and keeps the summary unchanged', async () => {
    h.configure({ 'gamification.penalty_mode': 'soft' });
    await h.service.createTask({ title: 'late', dueDate: '2026-11-07' });
    h.clock.setTime('2026-11-12T05:00:00.000Z');
    await h.rollover.check();
    const closures = await h.repos.closures.list();
    expect(closures.every((c) => c.summary.penaltyXp === 0 && !c.summary.penalties)).toBe(true);
  });

  it('decays an idle skill without ever dropping its level', async () => {
    const tree = await h.skills.createTree({ name: 'Rust' });
    const skill = await h.skills.createSkill(tree.id, { name: 'Syntax' });
    // 60 skill XP: level 1 (50) + 10 into level 1.
    await h.repos.xp.insert({
      amount: 60,
      reason: 'manual',
      skillId: skill.id,
      countsForProfile: false,
      logicalDate: '2026-11-07',
    });
    h.configure({ 'skills.decay_daily_pct': 50 });
    h.clock.setTime('2026-12-15T05:00:00.000Z'); // far beyond the 14 idle days
    await h.rollover.check();
    const xp = (await h.repos.skills.xpTotals()).get(skill.id) ?? 0;
    expect(xp).toBeLessThan(60);
    expect(xp).toBeGreaterThanOrEqual(50);
    // The profile is untouched by skill decay.
    expect(await profileXp()).toBe(0);
  });
});
