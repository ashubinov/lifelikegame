import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

describe('profile editing', () => {
  it('trims the name, clears an empty bio and announces the change', async () => {
    const updated = await h.profile.updateProfile({ displayName: '  Анна  ', bio: '   ' });
    expect(updated).toMatchObject({ displayName: 'Анна', bio: null });
    expect(h.eventsOf('profile.changed')).toHaveLength(1);
    expect((await h.profile.updateProfile({ bio: ' Учу Rust ' })).bio).toBe('Учу Rust');
  });

  it('stores and clears the avatar path', async () => {
    expect((await h.profile.setAvatarPath('avatar-1.webp')).avatarPath).toBe('avatar-1.webp');
    expect((await h.profile.setAvatarPath(null)).avatarPath).toBeNull();
  });

  it('marks onboarding done and can reset it', async () => {
    await h.profile.setOnboardingCompleted(true);
    expect((await h.repos.profile.get()).onboardingCompleted).toBe(true);
    await h.profile.setOnboardingCompleted(false);
    expect((await h.repos.profile.get()).onboardingCompleted).toBe(false);
  });
});

describe('equipping cosmetics', () => {
  it('equips an unlocked frame and title, and allows "none"', async () => {
    await h.achievements.syncLevelCosmetics({ silent: true });
    await h.profile.equipFrame('frame.thin');
    await h.profile.equipTitle('title.novice');
    expect(await h.repos.profile.get()).toMatchObject({
      avatarFrameId: 'frame.thin',
      titleId: 'title.novice',
    });
    await h.profile.equipFrame(null);
    await h.profile.equipTitle(null);
    expect(await h.repos.profile.get()).toMatchObject({ avatarFrameId: null, titleId: null });
  });

  it('refuses a locked cosmetic, an unknown one and one of the wrong type', async () => {
    await expect(h.profile.equipFrame('frame.aurora')).rejects.toMatchObject({
      code: 'cosmetic_locked',
    });
    await expect(h.profile.equipFrame('frame.nope')).rejects.toMatchObject({
      code: 'cosmetic_not_found',
    });
    await expect(h.profile.equipFrame('title.novice')).rejects.toMatchObject({
      code: 'wrong_type',
    });
    await expect(h.profile.equipTitle('frame.thin')).rejects.toMatchObject({ code: 'wrong_type' });
  });

  it('"unlock all cosmetics" opens everything without changing the table', async () => {
    h.configure({ 'gamification.unlock_all_cosmetics': true });
    await h.profile.equipFrame('frame.aurora');
    expect((await h.repos.profile.get()).avatarFrameId).toBe('frame.aurora');
    expect((await h.repos.cosmetics.get('frame.aurora'))?.unlockedAt).toBeNull();
  });

  it('reaching the level opens the frame', async () => {
    await h.repos.xp.insert({ amount: 600, reason: 'manual', logicalDate: '2026-11-07' });
    await h.repos.xp.recordLevelUp(5, 600);
    await h.achievements.syncLevelCosmetics({ silent: true });
    await h.profile.equipFrame('frame.double');
    expect((await h.repos.profile.get()).avatarFrameId).toBe('frame.double');
  });
});

describe('lifetime stats', () => {
  it('sums up tasks, goals, streak, XP and the achievement count', async () => {
    await h.achievements.seedBuiltins();
    const a = await h.service.createTask({ title: 'a' });
    const b = await h.service.createTask({ title: 'b' });
    await h.service.completeTask(a.id);
    await h.service.completeTask(b.id);
    const goal = await h.goals.createGoal({ title: 'G' });
    await h.goals.completeGoal(goal.id);
    await h.achievements.evaluateAll();

    const stats = await h.profile.lifetimeStats();
    expect(stats).toMatchObject({
      tasksDone: 2,
      goalsCompleted: 1,
      bestStreak: 1,
      focusHours: 0,
      skillsMastered: 0,
      notesWritten: 0,
    });
    expect(stats.totalXp).toBe(await h.repos.xp.totalProfileXp());
    expect(stats.achievementsTotal).toBeGreaterThanOrEqual(40);
    expect(stats.achievementsUnlocked).toBeGreaterThanOrEqual(2);
  });
});
