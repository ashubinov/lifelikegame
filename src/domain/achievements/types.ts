/** Achievement domain types (docs/02-data-model.md "achievements", docs/features/achievements.md). */
import { z } from 'zod';
import type { Criteria } from './dsl';

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];

export const ACHIEVEMENT_CATEGORIES = [
  'tasks',
  'habits',
  'goals',
  'skills',
  'streaks',
  'notes',
  'focus',
  'reviews',
  'meta',
  'custom',
] as const;
export type AchievementCategory = (typeof ACHIEVEMENT_CATEGORIES)[number];

export const ACHIEVEMENT_SOURCES = ['builtin', 'user', 'ai'] as const;
export type AchievementSource = (typeof ACHIEVEMENT_SOURCES)[number];

export const MAX_ACHIEVEMENT_TITLE = 80;
export const MAX_ACHIEVEMENT_DESCRIPTION = 400;
export const MAX_XP_REWARD = 10_000;

export interface Achievement {
  id: string;
  /** Stable key of a built-in (`first_task`); `null` for user and AI achievements. */
  key: string | null;
  /** An i18n key for built-ins (`ach.first_task.title`), literal text otherwise. */
  title: string;
  description: string;
  /** A lucide icon name. */
  icon: string;
  rarity: Rarity;
  category: AchievementCategory;
  criteria: Criteria;
  hidden: boolean;
  /** XP granted by user and AI achievements. Built-ins use the per-rarity settings table. */
  xpReward: number;
  rewardCosmeticId: string | null;
  goalId: string | null;
  skillId: string | null;
  treeId: string | null;
  source: AchievementSource;
  proposalId: string | null;
  progressCurrent: number | null;
  progressTarget: number | null;
  unlockedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** Fields of a user-made achievement (the editor's form). */
export const newAchievementSchema = z.object({
  title: z.string().trim().min(1).max(MAX_ACHIEVEMENT_TITLE),
  description: z.string().trim().max(MAX_ACHIEVEMENT_DESCRIPTION).default(''),
  icon: z.string().trim().min(1).max(60).default('trophy'),
  rarity: z.enum(RARITIES).default('common'),
  category: z.enum(ACHIEVEMENT_CATEGORIES).default('custom'),
  hidden: z.boolean().default(false),
  xpReward: z.number().int().min(0).max(MAX_XP_REWARD).default(0),
  goalId: z.string().min(1).nullable().default(null),
  skillId: z.string().min(1).nullable().default(null),
  treeId: z.string().min(1).nullable().default(null),
});
export type NewAchievementFields = z.input<typeof newAchievementSchema>;

/** The XP an achievement pays when it unlocks (docs/04-gamification.md §1.5). */
export function achievementXp(
  achievement: Pick<Achievement, 'source' | 'rarity' | 'xpReward'>,
  byRarity: Readonly<Record<Rarity, number>>,
): number {
  return achievement.source === 'builtin' ? byRarity[achievement.rarity] : achievement.xpReward;
}

/** Sort weight of a rarity (rarest = highest). */
export function rarityRank(rarity: Rarity): number {
  return RARITIES.indexOf(rarity);
}

/** The achievement as the gallery may show it: hidden ones reveal nothing until unlocked. */
export function isConcealed(achievement: Pick<Achievement, 'hidden' | 'unlockedAt'>): boolean {
  return achievement.hidden && achievement.unlockedAt === null;
}
