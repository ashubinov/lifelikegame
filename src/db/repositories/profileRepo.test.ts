import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { createProfileRepo, type ProfileRepo } from './profileRepo';

let t: TestDb;
let clock: FakeClock;
let repo: ProfileRepo;

beforeEach(() => {
  t = createTestDb();
  clock = new FakeClock('2026-11-07T10:00:00.000Z');
  repo = createProfileRepo(t.db, clock);
});

describe('profileRepo.get', () => {
  it('returns the seeded profile with sensible empty values', async () => {
    const profile = await repo.get();
    expect(profile).toMatchObject({
      displayName: '',
      avatarPath: null,
      // Migration 0004 equips the thinnest frame and the first title for a new player.
      avatarFrameId: 'frame.thin',
      titleId: 'title.novice',
      bio: null,
      showcaseAchievementIds: [],
      freezeTokens: 0,
      bestStreak: 0,
      onboardingCompleted: false,
    });
    expect(profile.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('re-creates the row if it was removed', async () => {
    t.raw.prepare("DELETE FROM profile WHERE id = 'me'").run();
    const profile = await repo.get();
    expect(profile.displayName).toBe('');
    expect(profile.createdAt).toBe('2026-11-07T10:00:00.000Z');
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM profile').get()).toEqual({ n: 1 });
  });
});

describe('profileRepo.update', () => {
  it('updates only the given fields and returns the fresh profile', async () => {
    const updated = await repo.update({ displayName: 'Анна', bio: 'Учу Rust' });
    expect(updated.displayName).toBe('Анна');
    expect(updated.bio).toBe('Учу Rust');
    expect(updated.freezeTokens).toBe(0); // untouched
  });

  it('sets updated_at from the clock but keeps created_at', async () => {
    const before = await repo.get();
    clock.advanceMinutes(30);
    const after = await repo.update({ displayName: 'Boris' });
    expect(after.updatedAt).toBe('2026-11-07T10:30:00.000Z');
    expect(after.createdAt).toBe(before.createdAt);
  });

  it('stores the showcase as JSON and the onboarding flag as 0/1', async () => {
    const updated = await repo.update({
      showcaseAchievementIds: ['a1', 'a2'],
      onboardingCompleted: true,
    });
    expect(updated.showcaseAchievementIds).toEqual(['a1', 'a2']);
    expect(updated.onboardingCompleted).toBe(true);
    expect(
      t.raw
        .prepare(
          "SELECT showcase_achievement_ids, onboarding_completed FROM profile WHERE id = 'me'",
        )
        .get(),
    ).toEqual({ showcase_achievement_ids: '["a1","a2"]', onboarding_completed: 1 });
  });

  it('can set nullable fields back to null', async () => {
    await repo.update({ bio: 'x', avatarPath: 'me.webp' });
    const cleared = await repo.update({ bio: null, avatarPath: null });
    expect(cleared.bio).toBeNull();
    expect(cleared.avatarPath).toBeNull();
  });

  it('trims the display name', async () => {
    expect((await repo.update({ displayName: '  Анна  ' })).displayName).toBe('Анна');
  });

  it('rejects invalid patches without touching the row', async () => {
    await expect(repo.update({ freezeTokens: 4 })).rejects.toThrow();
    await expect(
      repo.update({ showcaseAchievementIds: Array(7).fill('a') as string[] }),
    ).rejects.toThrow();
    // @ts-expect-error unknown field
    await expect(repo.update({ id: 'other' })).rejects.toThrow();
    expect((await repo.get()).freezeTokens).toBe(0);
  });

  it('is a no-op for an empty patch', async () => {
    const before = await repo.get();
    clock.advanceDays(1);
    expect(await repo.update({})).toEqual(before);
  });

  it('rejects a foreign key that points to a missing cosmetic', async () => {
    await expect(repo.update({ avatarFrameId: 'frame.nope' })).rejects.toThrow(/FOREIGN KEY/);
  });

  it('accepts a real cosmetic as the frame', async () => {
    // The catalogue is seeded by migration 0004.
    expect((await repo.update({ avatarFrameId: 'frame.double' })).avatarFrameId).toBe(
      'frame.double',
    );
  });
});
