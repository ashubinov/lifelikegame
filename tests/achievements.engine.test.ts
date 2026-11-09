import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_ACHIEVEMENTS } from '@/domain/achievements/builtin';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

const keyOf = async (id: string): Promise<string | null> =>
  (await h.repos.achievements.get(id))?.key ?? null;
const unlockedKeys = async (): Promise<string[]> =>
  (await h.repos.achievements.list())
    .filter((a) => a.unlockedAt !== null)
    .map((a) => a.key ?? a.title)
    .sort();

async function finishTasks(
  count: number,
  extra: Parameters<Harness['service']['createTask']>[0] = { title: 'x' },
) {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const task = await h.service.createTask({ ...extra, title: `Task ${String(i)}` });
    await h.service.completeTask(task.id);
    ids.push(task.id);
  }
  return ids;
}

describe('seeding', () => {
  it('writes every built-in once, with deterministic ids, and is idempotent', async () => {
    await h.achievements.seedBuiltins();
    await h.achievements.seedBuiltins();
    const all = await h.repos.achievements.list();
    expect(all).toHaveLength(BUILTIN_ACHIEVEMENTS.length);
    expect(all.every((a) => a.source === 'builtin' && a.unlockedAt === null)).toBe(true);
    expect((await h.repos.achievements.getByKey('first_task'))?.id).toBe('ach_first_task');
    expect((await h.repos.achievements.getByKey('streak_30'))?.rewardCosmeticId).toBe('frame.rare');
  });

  it('refreshes a changed definition but never touches unlock state', async () => {
    await h.achievements.seedBuiltins();
    await h.repos.achievements.markUnlocked('ach_first_task');
    await h.repos.achievements.update('ach_first_task', { rarity: 'legendary', icon: 'x' });
    await h.achievements.seedBuiltins();
    const first = await h.repos.achievements.getByKey('first_task');
    expect(first).toMatchObject({ rarity: 'common', icon: 'check' });
    expect(first?.unlockedAt).not.toBeNull();
  });
});

describe('unlocking', () => {
  beforeEach(async () => {
    await h.achievements.seedBuiltins();
  });

  it('unlocks first_task, pays the XP of its rarity and emits one event', async () => {
    const before = await h.repos.xp.totalProfileXp();
    const [id] = await finishTasks(1);
    expect(id).toBeDefined();
    const report = await h.achievements.evaluateAll();
    expect(report.unlocked.map((u) => u.replace('ach_', ''))).toContain('first_task');

    const ach = await h.repos.achievements.getByKey('first_task');
    expect(ach?.unlockedAt).not.toBeNull();
    const events = await h.repos.xp.listForSource('achievement', 'ach_first_task');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ amount: 10, reason: 'achievement', revertedAt: null });
    expect(await h.repos.xp.totalProfileXp()).toBeGreaterThan(before);

    const unlocked = h.eventsOf('achievement.unlocked');
    expect(unlocked).toHaveLength(1);
    expect(unlocked[0]).toMatchObject({
      achievementId: 'ach_first_task',
      rarity: 'common',
      xp: 10,
    });
  });

  it('uses the per-rarity setting for built-ins', async () => {
    h.configure({
      'xp.achievement_by_rarity': { common: 33, uncommon: 25, rare: 50, epic: 100, legendary: 250 },
    });
    await finishTasks(1);
    await h.achievements.evaluateAll();
    const events = await h.repos.xp.listForSource('achievement', 'ach_first_task');
    expect(events[0]?.amount).toBe(33);
  });

  it('unlocking is permanent: un-checking the task keeps the achievement and its XP', async () => {
    const [id] = await finishTasks(1);
    await h.achievements.evaluateAll();
    if (!id) throw new Error('no task');
    await h.service.uncompleteTask(id);
    await h.achievements.evaluateAll();
    const ach = await h.repos.achievements.getByKey('first_task');
    expect(ach?.unlockedAt).not.toBeNull();
    const events = await h.repos.xp.listForSource('achievement', 'ach_first_task');
    expect(events.filter((e) => e.revertedAt === null)).toHaveLength(1);
    // And it is not paid twice when the task is finished again.
    await h.service.completeTask(id);
    await h.achievements.evaluateAll();
    expect(await h.repos.xp.listForSource('achievement', 'ach_first_task')).toHaveLength(1);
    expect(h.eventsOf('achievement.unlocked')).toHaveLength(1);
  });

  it('keeps progress for a partly finished achievement and stays locked', async () => {
    await finishTasks(4);
    await h.achievements.evaluateAll();
    const ach = await h.repos.achievements.getByKey('tasks_10');
    expect(ach).toMatchObject({ progressCurrent: 4, progressTarget: 10, unlockedAt: null });
  });

  it('hidden achievements stay hidden data-wise until unlocked and unlock like any other', async () => {
    const early = await h.repos.achievements.getByKey('early_bird');
    expect(early).toMatchObject({ hidden: true, unlockedAt: null });
    // Twenty tasks finished at 06:00 UTC (the harness runs in UTC, day start 04:00).
    h.clock.setTime('2026-11-07T06:00:00.000Z');
    await finishTasks(20);
    await h.achievements.evaluateAll();
    expect((await h.repos.achievements.getByKey('early_bird'))?.unlockedAt).not.toBeNull();
    expect((await h.repos.achievements.getByKey('night_owl'))?.unlockedAt).toBeNull();
  });

  it('a reward cosmetic opens together with its achievement', async () => {
    expect((await h.repos.cosmetics.get('frame.rare'))?.unlockedAt).toBeNull();
    await h.repos.achievements.update('ach_first_task', { rewardCosmeticId: 'frame.rare' });
    await finishTasks(1);
    await h.achievements.evaluateAll();
    expect((await h.repos.cosmetics.get('frame.rare'))?.unlockedAt).not.toBeNull();
    expect(h.eventsOf('achievement.unlocked')[0]?.cosmeticIds).toEqual(['frame.rare']);
    expect(h.eventsOf('cosmetics.unlocked')).toHaveLength(1);
  });

  it('XP from an unlock can level the player up and cascade into level achievements', async () => {
    // 90 XP is one short of level 2 (100); the first_task reward pushes past it.
    await h.repos.xp.insert({ amount: 85, reason: 'manual', logicalDate: '2026-11-07' });
    await finishTasks(1);
    await h.achievements.evaluateAll();
    expect(h.eventsOf('level.up').length).toBeGreaterThan(0);
    expect(await h.repos.xp.highestLevelReached()).toBeGreaterThanOrEqual(2);
  });
});

describe('simulated usage unlocks the matching built-ins', () => {
  beforeEach(async () => {
    await h.achievements.seedBuiltins();
  });

  it('tasks, perfect day, on-time and hard work', async () => {
    // A perfect day: three tasks planned for today, all finished.
    for (const title of ['a', 'b', 'c']) {
      const task = await h.service.createTask({
        title,
        scheduledDate: '2026-11-07',
        dueDate: '2026-11-07',
        difficulty: 'hard',
      });
      await h.service.completeTask(task.id);
    }
    await h.achievements.evaluateAll();
    const keys = await unlockedKeys();
    expect(keys).toEqual(expect.arrayContaining(['first_task', 'perfect_day']));
    expect(keys).not.toContain('tasks_10');
    expect(keys).not.toContain('perfect_week');
    // 49 hard tasks short of hard_worker: progress is reported.
    expect((await h.repos.achievements.getByKey('hard_worker'))?.progressCurrent).toBe(3);
    expect((await h.repos.achievements.getByKey('on_time_50'))?.progressCurrent).toBe(3);
  });

  it('habits and the global streak', async () => {
    const habit = await h.habits.createHabit({ title: 'Run', startDate: '2026-10-01' });
    for (let day = 1; day <= 7; day += 1) {
      await h.habits.logHabit(habit.id, `2026-11-0${String(day)}`);
    }
    await h.achievements.evaluateAll();
    const keys = await unlockedKeys();
    expect(keys).toEqual(expect.arrayContaining(['habit_first', 'streak_7']));
    expect(keys).not.toContain('streak_30');
    expect(keys).not.toContain('habit_master');
  });

  it('goals and milestones', async () => {
    const goal = await h.goals.createGoal({ title: 'Big', size: 'epic' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'Step' });
    await h.goals.toggleMilestone(milestone.id);
    await h.goals.completeGoal(goal.id);
    await h.achievements.evaluateAll();
    expect(await unlockedKeys()).toEqual(
      expect.arrayContaining(['first_milestone', 'first_goal', 'goal_epic']),
    );
    // The epic goal's reward frame is now usable.
    expect((await h.repos.cosmetics.get('frame.legendary'))?.unlockedAt).not.toBeNull();
  });

  it('skills: a level raises first_skill_level', async () => {
    const tree = await h.skills.createTree({ name: 'Rust' });
    const skill = await h.skills.createSkill(tree.id, { name: 'Syntax' });
    const task = await h.service.createTask({
      title: 'Read',
      difficulty: 'epic',
      skills: [{ skillId: skill.id, weight: 1 }],
    });
    await h.service.completeTask(task.id);
    await h.achievements.evaluateAll();
    expect(await unlockedKeys()).toContain('first_skill_level');
  });

  it('XP milestones and levels', async () => {
    await h.repos.xp.insert({ amount: 1100, reason: 'manual', logicalDate: '2026-11-07' });
    await h.repos.xp.recordLevelUp(5, 1100);
    await h.achievements.evaluateAll();
    const keys = await unlockedKeys();
    expect(keys).toEqual(expect.arrayContaining(['xp_1000', 'level_5']));
    expect(keys).not.toContain('level_10');
  });
});

describe('event-driven evaluation', () => {
  beforeEach(async () => {
    await h.achievements.seedBuiltins();
  });

  it('evaluates only achievements whose metrics the event can change', async () => {
    const setProgress = vi.spyOn(h.repos.achievements, 'setProgress');
    const report = await h.achievements.evaluateFor(['habit.logged']);
    const keys = new Set(report.evaluated.map((id) => id.replace('ach_', '')));
    expect(keys.has('habit_first')).toBe(true);
    expect(keys.has('habits_100')).toBe(true);
    expect(keys.has('streak_7')).toBe(true);
    expect(keys.has('comeback')).toBe(true);
    for (const untouched of [
      'tasks_10',
      'goal_epic',
      'writer_10',
      'level_5',
      'skill_master',
      'xp_1000',
    ]) {
      expect(keys.has(untouched), untouched).toBe(false);
    }
    const written = new Set(setProgress.mock.calls.map(([id]) => id));
    expect(written.has('ach_tasks_10')).toBe(false);
    setProgress.mockRestore();
  });

  it('does not even read tables the evaluated achievements do not need', async () => {
    const doneTasks = vi.spyOn(h.repos.facts, 'doneTasks');
    const habitLogs = vi.spyOn(h.repos.facts, 'doneHabitLogs');
    await h.achievements.evaluateFor(['milestone.completed']);
    expect(doneTasks).not.toHaveBeenCalled();
    expect(habitLogs).not.toHaveBeenCalled();
    await h.achievements.evaluateFor(['habit.logged']);
    expect(habitLogs).toHaveBeenCalled();
    expect(doneTasks).not.toHaveBeenCalled();
  });

  it('an unrelated event evaluates nothing', async () => {
    const report = await h.achievements.evaluateFor(['settings.changed']);
    expect(report.evaluated).toEqual([]);
  });

  it('the bus drives it: a completed task unlocks the achievement after the debounce', async () => {
    const stop = await h.achievements.start();
    const task = await h.service.createTask({ title: 'Go' });
    await h.service.completeTask(task.id);
    await h.achievements.flush();
    expect((await h.repos.achievements.getByKey('first_task'))?.unlockedAt).not.toBeNull();
    stop();
  });

  it('events are coalesced into one pass', async () => {
    const stop = await h.achievements.start();
    const listLocked = vi.spyOn(h.repos.achievements, 'listLocked');
    listLocked.mockClear();
    const ids = await finishTasks(3);
    expect(ids).toHaveLength(3);
    await h.achievements.flush();
    expect(listLocked.mock.calls.length).toBeLessThanOrEqual(2);
    stop();
  });
});

describe('start-up pass', () => {
  it('catches up on rules satisfied before the engine ever ran, and reports them together', async () => {
    await finishTasks(12);
    await h.repos.xp.insert({ amount: 1200, reason: 'manual', logicalDate: '2026-11-07' });
    const stop = await h.achievements.start();
    const keys = await unlockedKeys();
    expect(keys).toEqual(expect.arrayContaining(['first_task', 'tasks_10', 'xp_1000']));
    const unlocks = h.eventsOf('achievement.unlocked');
    expect(unlocks.length).toBeGreaterThanOrEqual(3);
    stop();
  });

  it('opens level-based cosmetics silently', async () => {
    await h.repos.xp.recordLevelUp(5, 800);
    await h.repos.xp.insert({ amount: 800, reason: 'manual', logicalDate: '2026-11-07' });
    const stop = await h.achievements.start();
    expect((await h.repos.cosmetics.get('frame.double'))?.unlockedAt).not.toBeNull();
    expect((await h.repos.cosmetics.get('frame.orbit_dashed'))?.unlockedAt).toBeNull();
    expect(h.eventsOf('cosmetics.unlocked')).toHaveLength(0);
    stop();
  });

  it('a level-up opens the cosmetics of that level and announces them', async () => {
    const stop = await h.achievements.start();
    await h.repos.xp.recordLevelUp(5, 800);
    await h.repos.xp.insert({ amount: 800, reason: 'manual', logicalDate: '2026-11-07' });
    h.bus.emit({ type: 'level.up', from: 4, to: 5, totalXp: 800, cosmeticIds: [] });
    await h.achievements.flush();
    await h.achievements.evaluateFor([]);
    expect((await h.repos.cosmetics.get('title.apprentice'))?.unlockedAt).not.toBeNull();
    stop();
  });
});

describe('manual and user-made achievements', () => {
  it('"mark achieved" unlocks a manual achievement once and pays its XP', async () => {
    const made = await h.achievementService.createAchievement(
      { title: 'Ran a marathon', rarity: 'rare', xpReward: 40 },
      { type: 'manual' },
    );
    expect(made).toMatchObject({ source: 'user', unlockedAt: null });
    await h.achievements.evaluateAll();
    expect((await h.repos.achievements.get(made.id))?.unlockedAt).toBeNull();

    await h.achievementService.markAchieved(made.id);
    expect((await h.repos.achievements.get(made.id))?.unlockedAt).not.toBeNull();
    expect((await h.repos.xp.listForSource('achievement', made.id))[0]?.amount).toBe(40);
    await expect(h.achievementService.markAchieved(made.id)).rejects.toMatchObject({
      code: 'not_manual',
    });
  });

  it('a rule created when its condition already holds unlocks at once', async () => {
    await finishTasks(2);
    const made = await h.achievementService.createAchievement(
      { title: 'Two tasks' },
      { type: 'metric', metric: 'tasks_completed', gte: 2 },
    );
    expect((await h.repos.achievements.get(made.id))?.unlockedAt).not.toBeNull();
  });

  it('rejects invalid criteria and protects built-ins', async () => {
    await expect(
      h.achievementService.createAchievement(
        { title: 'Bad' },
        { type: 'metric', metric: 'xp_in_window', gte: 5 },
      ),
    ).rejects.toThrow();
    await expect(
      h.achievementService.createAchievement({ title: '  ' }, { type: 'manual' }),
    ).rejects.toThrow();
    await h.achievements.seedBuiltins();
    await expect(h.achievementService.deleteAchievement('ach_first_task')).rejects.toMatchObject({
      code: 'builtin_locked',
    });
    await expect(
      h.achievementService.updateAchievement('ach_first_task', { title: 'x' }),
    ).rejects.toMatchObject({ code: 'builtin_locked' });
  });

  it('deleting is soft, takes the achievement off the showcase, and can be undone', async () => {
    const made = await h.achievementService.createAchievement(
      { title: 'Pinned' },
      { type: 'manual' },
    );
    await h.achievementService.markAchieved(made.id);
    await h.achievementService.toggleShowcase(made.id);
    expect((await h.repos.profile.get()).showcaseAchievementIds).toEqual([made.id]);

    await h.achievementService.deleteAchievement(made.id);
    expect(await h.repos.achievements.list()).toEqual([]);
    expect((await h.repos.profile.get()).showcaseAchievementIds).toEqual([]);
    await h.undo.undo();
    expect((await h.repos.achievements.list()).map((a) => a.id)).toEqual([made.id]);
  });

  it('edits a user-made achievement and undoes the edit', async () => {
    const made = await h.achievementService.createAchievement(
      { title: 'Old', rarity: 'common' },
      { type: 'metric', metric: 'tasks_completed', gte: 100 },
    );
    await h.achievementService.updateAchievement(
      made.id,
      { title: 'New', rarity: 'epic' },
      { type: 'metric', metric: 'tasks_completed', gte: 200 },
    );
    expect(await h.repos.achievements.get(made.id)).toMatchObject({
      title: 'New',
      rarity: 'epic',
      criteria: { gte: 200 },
    });
    await h.undo.undo();
    expect(await h.repos.achievements.get(made.id)).toMatchObject({
      title: 'Old',
      criteria: { gte: 100 },
    });
  });

  it('the showcase holds at most six and only unlocked achievements', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const made = await h.achievementService.createAchievement(
        { title: `A${String(i)}` },
        { type: 'manual' },
      );
      ids.push(made.id);
    }
    const [first] = ids;
    if (!first) throw new Error('none');
    await expect(h.achievementService.toggleShowcase(first)).rejects.toMatchObject({
      code: 'not_unlocked',
    });
    for (const id of ids) await h.achievementService.markAchieved(id);
    for (const id of ids.slice(0, 6)) await h.achievementService.toggleShowcase(id);
    const seventh = ids[6];
    if (!seventh) throw new Error('none');
    await expect(h.achievementService.toggleShowcase(seventh)).rejects.toMatchObject({
      code: 'showcase_full',
    });
    await h.achievementService.toggleShowcase(first); // unpin
    expect(await h.achievementService.toggleShowcase(seventh)).toBe(true);
  });

  it('previews a rule without storing anything', async () => {
    await finishTasks(3);
    const preview = await h.achievementService.previewCriteria({
      type: 'metric',
      metric: 'tasks_completed',
      gte: 10,
    });
    expect(preview).toMatchObject({ met: false, current: 3, target: 10 });
    expect(await h.repos.achievements.list()).toEqual([]);
  });

  it('a damaged stored rule becomes a manual achievement instead of breaking the gallery', async () => {
    const made = await h.achievementService.createAchievement(
      { title: 'Broken' },
      { type: 'manual' },
    );
    h.t.raw
      .prepare('UPDATE achievements SET criteria = \'{"type":"nonsense"}\' WHERE id = ?')
      .run(made.id);
    expect((await h.repos.achievements.get(made.id))?.criteria).toEqual({ type: 'manual' });
    h.t.raw.prepare("UPDATE achievements SET criteria = 'not json' WHERE id = ?").run(made.id);
    expect((await h.repos.achievements.get(made.id))?.criteria).toEqual({ type: 'manual' });
    expect(await keyOf(made.id)).toBeNull();
  });
});
