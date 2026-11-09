/** Pure view logic of the achievements gallery (tabs, filters, sorting, header stats). */
import {
  isConcealed,
  rarityRank,
  type Achievement,
  type AchievementCategory,
  type AchievementSource,
  type Rarity,
} from './types';

export const GALLERY_TABS = ['all', 'unlocked', 'in_progress', 'locked'] as const;
export type GalleryTab = (typeof GALLERY_TABS)[number];

export interface GalleryFilter {
  tab: GalleryTab;
  category: AchievementCategory | 'all';
  rarity: Rarity | 'all';
  source: AchievementSource | 'all';
  /** `goal:<id>`, `skill:<id>` or `all`. */
  link: string;
}

export const DEFAULT_GALLERY_FILTER: GalleryFilter = {
  tab: 'all',
  category: 'all',
  rarity: 'all',
  source: 'all',
  link: 'all',
};

/** Locked, with measurable progress, and not hidden (a hidden one never shows progress). */
export function isInProgress(achievement: Achievement): boolean {
  return (
    achievement.unlockedAt === null &&
    !isConcealed(achievement) &&
    achievement.criteria.type !== 'manual' &&
    (achievement.progressCurrent ?? 0) > 0
  );
}

function ratio(achievement: Achievement): number {
  const { progressCurrent: current, progressTarget: target } = achievement;
  if (current === null || target === null || target <= 0) return 0;
  return Math.min(1, current / target);
}

export function matchesFilter(achievement: Achievement, filter: GalleryFilter): boolean {
  const unlocked = achievement.unlockedAt !== null;
  switch (filter.tab) {
    case 'unlocked':
      if (!unlocked) return false;
      break;
    case 'in_progress':
      if (!isInProgress(achievement)) return false;
      break;
    case 'locked':
      if (unlocked || isInProgress(achievement)) return false;
      break;
    case 'all':
      break;
  }
  if (filter.category !== 'all' && achievement.category !== filter.category) return false;
  if (filter.rarity !== 'all' && achievement.rarity !== filter.rarity) return false;
  if (filter.source !== 'all' && achievement.source !== filter.source) return false;
  if (filter.link !== 'all') {
    const [kind, id] = filter.link.split(':');
    if (kind === 'goal' && achievement.goalId !== id) return false;
    if (kind === 'skill' && achievement.skillId !== id) return false;
  }
  return true;
}

/**
 * Unlocked first (newest first), then by progress, then the rarer ones before the common ones;
 * ties fall back to the title so the order is stable.
 */
export function sortGallery(items: readonly Achievement[]): Achievement[] {
  return [...items].sort((a, b) => {
    const aUnlocked = a.unlockedAt !== null;
    const bUnlocked = b.unlockedAt !== null;
    if (aUnlocked !== bUnlocked) return aUnlocked ? -1 : 1;
    if (aUnlocked && bUnlocked) {
      return (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? '');
    }
    const byProgress = ratio(b) - ratio(a);
    if (byProgress !== 0) return byProgress;
    const byRarity = rarityRank(a.rarity) - rarityRank(b.rarity);
    if (byRarity !== 0) return byRarity;
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  });
}

export interface GalleryStats {
  unlocked: number;
  total: number;
  /** 0..100, rounded. */
  percent: number;
  rarest: Achievement | null;
}

export function galleryStats(items: readonly Achievement[]): GalleryStats {
  const unlockedItems = items.filter((a) => a.unlockedAt !== null);
  const rarest =
    [...unlockedItems].sort(
      (a, b) =>
        rarityRank(b.rarity) - rarityRank(a.rarity) ||
        (a.unlockedAt ?? '').localeCompare(b.unlockedAt ?? ''),
    )[0] ?? null;
  return {
    unlocked: unlockedItems.length,
    total: items.length,
    percent: items.length === 0 ? 0 : Math.round((unlockedItems.length / items.length) * 100),
    rarest,
  };
}
