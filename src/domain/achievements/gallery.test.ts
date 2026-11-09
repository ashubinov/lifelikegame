import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GALLERY_FILTER,
  galleryStats,
  isInProgress,
  matchesFilter,
  sortGallery,
} from './gallery';
import { achievementXp, isConcealed, rarityRank, type Achievement } from './types';

let n = 0;
function ach(overrides: Partial<Achievement> = {}): Achievement {
  n += 1;
  return {
    id: `a${String(n)}`,
    key: null,
    title: `T${String(n)}`,
    description: '',
    icon: 'trophy',
    rarity: 'common',
    category: 'tasks',
    criteria: { type: 'metric', metric: 'tasks_completed', gte: 10 },
    hidden: false,
    xpReward: 0,
    rewardCosmeticId: null,
    goalId: null,
    skillId: null,
    treeId: null,
    source: 'builtin',
    proposalId: null,
    progressCurrent: null,
    progressTarget: null,
    unlockedAt: null,
    createdAt: `2026-11-0${String((n % 9) + 1)}T00:00:00.000Z`,
    updatedAt: '2026-11-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('gallery tabs', () => {
  const unlocked = ach({ unlockedAt: '2026-11-05T00:00:00.000Z' });
  const partial = ach({ progressCurrent: 3, progressTarget: 10 });
  const untouched = ach({ progressCurrent: 0, progressTarget: 10 });
  const hiddenWithProgress = ach({ hidden: true, progressCurrent: 9, progressTarget: 10 });
  const manual = ach({ criteria: { type: 'manual' }, source: 'user' });
  const all = [unlocked, partial, untouched, hiddenWithProgress, manual];
  const tab = (t: 'all' | 'unlocked' | 'in_progress' | 'locked'): Achievement[] =>
    all.filter((a) => matchesFilter(a, { ...DEFAULT_GALLERY_FILTER, tab: t }));

  it('splits the achievements into the four tabs', () => {
    expect(tab('all')).toHaveLength(5);
    expect(tab('unlocked')).toEqual([unlocked]);
    expect(tab('in_progress')).toEqual([partial]);
    expect(tab('locked')).toEqual([untouched, hiddenWithProgress, manual]);
  });

  it('a hidden achievement never counts as in progress, and shows no progress', () => {
    expect(isInProgress(hiddenWithProgress)).toBe(false);
    expect(isConcealed(hiddenWithProgress)).toBe(true);
    expect(isConcealed({ hidden: true, unlockedAt: '2026-11-05T00:00:00.000Z' })).toBe(false);
  });

  it('filters by category, rarity, source and link', () => {
    const rare = ach({ rarity: 'rare', category: 'goals', source: 'user', goalId: 'g1' });
    const f = (patch: object): boolean =>
      matchesFilter(rare, { ...DEFAULT_GALLERY_FILTER, ...patch });
    expect(f({ category: 'goals' })).toBe(true);
    expect(f({ category: 'tasks' })).toBe(false);
    expect(f({ rarity: 'rare' })).toBe(true);
    expect(f({ rarity: 'epic' })).toBe(false);
    expect(f({ source: 'user' })).toBe(true);
    expect(f({ source: 'builtin' })).toBe(false);
    expect(f({ link: 'goal:g1' })).toBe(true);
    expect(f({ link: 'goal:g2' })).toBe(false);
    expect(f({ link: 'skill:s1' })).toBe(false);
  });
});

describe('sorting and stats', () => {
  it('puts unlocked first (newest first), then by progress, then rarer first', () => {
    const old = ach({ unlockedAt: '2026-11-01T00:00:00.000Z' });
    const recent = ach({ unlockedAt: '2026-11-09T00:00:00.000Z' });
    const near = ach({ progressCurrent: 9, progressTarget: 10 });
    const far = ach({ progressCurrent: 1, progressTarget: 10 });
    const rareLocked = ach({ rarity: 'rare' });
    const commonLocked = ach({ rarity: 'common' });
    const order = sortGallery([commonLocked, far, old, rareLocked, near, recent]);
    expect(order).toEqual([recent, old, near, far, commonLocked, rareLocked]);
  });

  it('reports the unlocked count, the percentage and the rarest unlocked one', () => {
    const items = [
      ach({ unlockedAt: '2026-11-01T00:00:00.000Z', rarity: 'common' }),
      ach({ unlockedAt: '2026-11-02T00:00:00.000Z', rarity: 'epic' }),
      ach(),
      ach(),
    ];
    const stats = galleryStats(items);
    expect(stats).toMatchObject({ unlocked: 2, total: 4, percent: 50 });
    expect(stats.rarest).toBe(items[1]);
    expect(galleryStats([])).toEqual({ unlocked: 0, total: 0, percent: 0, rarest: null });
  });
});

describe('xp and rarity', () => {
  const byRarity = { common: 10, uncommon: 25, rare: 50, epic: 100, legendary: 250 };
  it('built-ins pay the per-rarity setting; user achievements pay their own reward', () => {
    expect(achievementXp({ source: 'builtin', rarity: 'rare', xpReward: 0 }, byRarity)).toBe(50);
    expect(achievementXp({ source: 'user', rarity: 'rare', xpReward: 7 }, byRarity)).toBe(7);
    expect(achievementXp({ source: 'ai', rarity: 'common', xpReward: 0 }, byRarity)).toBe(0);
  });
  it('ranks rarities from common to legendary', () => {
    expect(rarityRank('common')).toBeLessThan(rarityRank('legendary'));
  });
});
