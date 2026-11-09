/**
 * The built-in achievements (docs/features/achievements.md). They are written to the table at
 * start-up (insert missing, refresh definitions) by key, so a later version can add or tune them
 * without a migration. Texts live in the `achievements` i18n namespace as `ach.<key>.title` and
 * `ach.<key>.description`.
 */
import { achievementIdOf } from '../cosmetics/catalog';
import type { Criteria } from './dsl';
import type { MetricName } from './metrics';
import type { AchievementCategory, Rarity } from './types';

export interface BuiltinAchievement {
  key: string;
  icon: string;
  rarity: Rarity;
  category: AchievementCategory;
  criteria: Criteria;
  hidden?: boolean;
  /** Key of a cosmetic (`frame.rare`) granted together with the achievement. */
  rewardCosmetic?: string;
}

const metric = (
  name: MetricName,
  gte: number,
  extra: Pick<Extract<Criteria, { type: 'metric' }>, 'filter' | 'window'> = {},
): Criteria => ({ type: 'metric', metric: name, gte, ...extra });
const streak = (gte: number): Criteria => ({ type: 'streak', scope: 'global', gte, which: 'best' });
const level = (gte: number): Criteria => ({ type: 'level', gte });

export const BUILTIN_ACHIEVEMENTS: readonly BuiltinAchievement[] = [
  // Tasks
  {
    key: 'first_task',
    icon: 'check',
    rarity: 'common',
    category: 'tasks',
    criteria: metric('tasks_completed', 1),
  },
  {
    key: 'tasks_10',
    icon: 'list-checks',
    rarity: 'common',
    category: 'tasks',
    criteria: metric('tasks_completed', 10),
  },
  {
    key: 'tasks_100',
    icon: 'list-checks',
    rarity: 'uncommon',
    category: 'tasks',
    criteria: metric('tasks_completed', 100),
  },
  {
    key: 'tasks_500',
    icon: 'layers',
    rarity: 'rare',
    category: 'tasks',
    criteria: metric('tasks_completed', 500),
  },
  {
    key: 'tasks_1000',
    icon: 'mountain',
    rarity: 'epic',
    category: 'tasks',
    criteria: metric('tasks_completed', 1000),
  },
  {
    key: 'hard_worker',
    icon: 'dumbbell',
    rarity: 'rare',
    category: 'tasks',
    criteria: metric('tasks_completed_hard_plus', 50),
  },
  {
    key: 'on_time_50',
    icon: 'clock',
    rarity: 'uncommon',
    category: 'tasks',
    criteria: metric('tasks_completed_on_time', 50),
  },
  {
    key: 'perfect_day',
    icon: 'sun',
    rarity: 'common',
    category: 'tasks',
    criteria: metric('perfect_days', 1),
  },
  {
    key: 'perfect_week',
    icon: 'calendar-check',
    rarity: 'rare',
    category: 'tasks',
    criteria: metric('perfect_days', 7, { window: { period: 'week' } }),
  },
  {
    key: 'marathon_week',
    icon: 'zap',
    rarity: 'rare',
    category: 'tasks',
    criteria: metric('tasks_completed', 50, { window: { period: 'week' } }),
  },
  {
    key: 'early_bird',
    icon: 'sunrise',
    rarity: 'uncommon',
    category: 'tasks',
    hidden: true,
    criteria: metric('early_tasks', 20),
  },
  {
    key: 'night_owl',
    icon: 'moon',
    rarity: 'uncommon',
    category: 'tasks',
    hidden: true,
    criteria: metric('late_tasks', 20),
  },

  // Streaks
  { key: 'streak_7', icon: 'flame', rarity: 'uncommon', category: 'streaks', criteria: streak(7) },
  {
    key: 'streak_30',
    icon: 'flame',
    rarity: 'rare',
    category: 'streaks',
    criteria: streak(30),
    rewardCosmetic: 'frame.rare',
  },
  {
    key: 'streak_100',
    icon: 'flame',
    rarity: 'epic',
    category: 'streaks',
    criteria: streak(100),
    rewardCosmetic: 'title.unstoppable',
  },
  {
    key: 'streak_365',
    icon: 'infinity',
    rarity: 'legendary',
    category: 'streaks',
    criteria: streak(365),
  },
  {
    key: 'comeback',
    icon: 'rotate-ccw',
    rarity: 'rare',
    category: 'streaks',
    hidden: true,
    criteria: metric('comebacks', 1),
  },

  // Habits
  {
    key: 'habit_first',
    icon: 'repeat',
    rarity: 'common',
    category: 'habits',
    criteria: metric('habit_logs_done', 1),
  },
  {
    key: 'habits_100',
    icon: 'repeat',
    rarity: 'uncommon',
    category: 'habits',
    criteria: metric('habit_logs_done', 100),
  },
  {
    key: 'habits_500',
    icon: 'repeat',
    rarity: 'rare',
    category: 'habits',
    criteria: metric('habit_logs_done', 500),
  },
  {
    key: 'habit_master',
    icon: 'badge-check',
    rarity: 'epic',
    category: 'habits',
    criteria: { type: 'streak', scope: 'any_habit', gte: 66, which: 'best' },
  },

  // Goals
  {
    key: 'first_milestone',
    icon: 'flag',
    rarity: 'common',
    category: 'goals',
    criteria: metric('milestones_completed', 1),
  },
  {
    key: 'milestones_10',
    icon: 'flag',
    rarity: 'uncommon',
    category: 'goals',
    criteria: metric('milestones_completed', 10),
  },
  {
    key: 'first_goal',
    icon: 'target',
    rarity: 'uncommon',
    category: 'goals',
    criteria: metric('goals_completed', 1),
  },
  {
    key: 'goals_5',
    icon: 'target',
    rarity: 'rare',
    category: 'goals',
    criteria: metric('goals_completed', 5),
  },
  {
    key: 'goal_epic',
    icon: 'crown',
    rarity: 'legendary',
    category: 'goals',
    criteria: { type: 'goal_completed', filter: { size: 'epic' } },
    rewardCosmetic: 'frame.legendary',
  },

  // Levels
  { key: 'level_5', icon: 'star', rarity: 'common', category: 'meta', criteria: level(5) },
  { key: 'level_10', icon: 'star', rarity: 'uncommon', category: 'meta', criteria: level(10) },
  { key: 'level_25', icon: 'star', rarity: 'epic', category: 'meta', criteria: level(25) },
  { key: 'level_50', icon: 'sparkles', rarity: 'legendary', category: 'meta', criteria: level(50) },

  // Skills
  {
    key: 'first_skill_level',
    icon: 'trending-up',
    rarity: 'common',
    category: 'skills',
    criteria: metric('skills_leveled', 1),
  },
  {
    key: 'skill_master',
    icon: 'graduation-cap',
    rarity: 'rare',
    category: 'skills',
    criteria: metric('skills_mastered', 1),
  },
  {
    key: 'tree_complete',
    icon: 'network',
    rarity: 'legendary',
    category: 'skills',
    criteria: metric('trees_completed', 1),
    rewardCosmetic: 'title.polymath',
  },

  // Notes, focus, reviews
  {
    key: 'writer_10',
    icon: 'notebook-pen',
    rarity: 'common',
    category: 'notes',
    criteria: metric('notes_created', 10),
  },
  {
    key: 'writer_10k_words',
    icon: 'feather',
    rarity: 'rare',
    category: 'notes',
    criteria: metric('note_words_written', 10_000),
  },
  {
    key: 'deep_focus',
    icon: 'timer',
    rarity: 'uncommon',
    category: 'focus',
    criteria: metric('focus_minutes', 600),
  },
  {
    key: 'reflective',
    icon: 'book-open',
    rarity: 'uncommon',
    category: 'reviews',
    criteria: metric('reviews_done', 4, { filter: { type: 'weekly' } }),
  },

  // Meta
  {
    key: 'ai_partner',
    icon: 'bot',
    rarity: 'common',
    category: 'meta',
    criteria: metric('ai_proposals_applied', 5),
  },
  {
    key: 'xp_1000',
    icon: 'gem',
    rarity: 'uncommon',
    category: 'meta',
    criteria: metric('xp_total', 1000),
  },
  {
    key: 'xp_10000',
    icon: 'gem',
    rarity: 'rare',
    category: 'meta',
    criteria: metric('xp_total', 10_000),
  },
  {
    key: 'active_days_30',
    icon: 'calendar-days',
    rarity: 'uncommon',
    category: 'meta',
    criteria: metric('active_days', 30),
  },
];

export function builtinAchievementId(key: string): string {
  return achievementIdOf(key);
}

export function builtinByKey(key: string): BuiltinAchievement | undefined {
  return BUILTIN_ACHIEVEMENTS.find((item) => item.key === key);
}
