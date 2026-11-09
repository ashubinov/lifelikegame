import { describe, expect, it } from 'vitest';
import type { SqlDriver } from '@/db/client';
import { createHarness } from '../utils/harness';

/**
 * `tauri-plugin-sql` hands every statement to a pool connection. A transaction only works if all
 * of its statements run one after another on the same connection; the transaction executor is not
 * behind the client's mutex, so code inside a transaction must never fire statements in parallel
 * (a `Promise.all` there makes the pool open extra connections and breaks every later
 * transaction of the session: "cannot commit - no transaction is active").
 *
 * This probe counts statements in flight at the same moment while the real services run.
 */
function probe(): { wrap: (driver: SqlDriver) => SqlDriver; max: () => number } {
  let inFlight = 0;
  let max = 0;
  const track = async <T>(run: () => Promise<T>): Promise<T> => {
    inFlight += 1;
    max = Math.max(max, inFlight);
    try {
      return await run();
    } finally {
      inFlight -= 1;
    }
  };
  return {
    wrap: (driver) => ({
      select: (sql, params) => track(() => driver.select(sql, params)),
      execute: (sql, params) => track(() => driver.execute(sql, params)),
      close: driver.close?.bind(driver),
    }),
    max: () => max,
  };
}

describe('statements never overlap', () => {
  it('through the task, goal, habit, recurrence and day-close services', async () => {
    const p = probe();
    const h = createHarness('2026-10-20T12:00:00.000Z', {}, { wrapDriver: p.wrap });

    // Tasks and goals.
    const goal = await h.goals.createGoal({ title: 'Goal' });
    const task = await h.service.createTask({
      title: 'Task',
      scheduledDate: '2026-10-20',
      goalId: goal.id,
    });
    await h.service.completeTask(task.id);
    await h.service.uncompleteTask(task.id);

    // Habits: logging, a streak bonus, clearing, notes, editing.
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-14' });
    for (let day = 14; day <= 20; day += 1) {
      await h.habits.logHabit(habit.id, `2026-10-${String(day)}`);
    }
    await h.habits.setLogNote(habit.id, '2026-10-20', 'note');
    await h.habits.updateHabit(habit.id, { title: 'Run more', kind: 'count', targetValue: 3 });
    await h.habits.clearLog(habit.id, '2026-10-20');
    const weekly = await h.habits.createHabit({
      title: 'Gym',
      schedule: { type: 'times_per_week', n: 2 },
      startDate: '2026-10-14',
    });
    await h.habits.logHabit(weekly.id, '2026-10-19');

    // Recurring series, both modes, edits and stopping.
    const daily = await h.service.createTask({ title: 'Water', scheduledDate: '2026-10-20' });
    await h.recurrence.makeRecurring(daily.id, { freq: 'daily' });
    await h.recurrence.updateSeries(daily.id, { fields: { title: 'Water plants' } });
    await h.recurrence.updateSeries(daily.id, { rule: { freq: 'weekly', byWeekday: [1] } });
    const chore = await h.service.createTask({ title: 'Filter', scheduledDate: '2026-10-20' });
    await h.recurrence.makeRecurring(chore.id, { freq: 'daily', mode: 'after_completion' });
    await h.service.completeTask(chore.id);
    await h.service.uncompleteTask(chore.id);
    await h.recurrence.stopSeries(daily.id);

    // Several days close at once: rollover, freezes, token earning, materialisation.
    await h.repos.habits.update(habit.id, { freezeTokens: 1 });
    await h.repos.profile.update({ freezeTokens: 1 });
    h.clock.setTime('2026-10-27T12:00:00.000Z');
    await h.rollover.check();
    await h.recurrence.materialize();

    expect((await h.repos.closures.list()).length).toBeGreaterThan(0);
    expect(p.max()).toBe(1);
  });

  it('through the achievement engine, its unlock transaction and the profile stats', async () => {
    const p = probe();
    const h = createHarness('2026-10-20T12:00:00.000Z', {}, { wrapDriver: p.wrap });
    await h.achievements.seedBuiltins();
    const tree = await h.skills.createTree({ name: 'Rust' });
    const skill = await h.skills.createSkill(tree.id, { name: 'Syntax' });
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-14' });
    await h.habits.logHabit(habit.id, '2026-10-20');
    const task = await h.service.createTask({
      title: 'Task',
      scheduledDate: '2026-10-20',
      skills: [{ skillId: skill.id, weight: 1 }],
    });
    await h.service.completeTask(task.id);
    const goal = await h.goals.createGoal({ title: 'Goal' });
    await h.goals.completeGoal(goal.id);

    // Every section the metrics can read, in one pass, and an unlock with a level-up behind it.
    await h.repos.xp.insert({ amount: 1500, reason: 'manual', logicalDate: '2026-10-20' });
    const report = await h.achievements.evaluateAll();
    expect(report.unlocked.length).toBeGreaterThan(0);
    await h.achievements.syncLevelCosmetics();
    await h.achievementService.createAchievement(
      { title: 'Mine' },
      {
        type: 'all',
        of: [
          { type: 'streak', scope: { habitId: habit.id }, gte: 1 },
          { type: 'skill_level', skillId: skill.id, gte: 1 },
          { type: 'skill_mastered', treeId: tree.id, count: 'all' },
          { type: 'milestone_completed', milestoneId: 'none' },
        ],
      },
    );
    await h.profile.lifetimeStats();

    expect(p.max()).toBe(1);
  });
});
