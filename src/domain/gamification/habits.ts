/**
 * Habit XP, streak milestones and freeze tokens (docs/04-gamification.md §1.3, §4.3).
 *
 *  - boolean habit done → base XP of its difficulty;
 *  - count / duration → `base × min(value / target, 1)`;
 *  - the global streak multiplier applies (anti-farm and the on-time bonus are task-only);
 *  - 7 / 30 / 100 / 365 consecutive occurrences grant +50 / +200 / +500 / +1500 once.
 */
import type { Difficulty } from '../tasks/types';
import type { HabitKind } from '../habits/types';
import { progressShare } from '../habits/logs';
import { streakMultiplier, type XpRules } from './xp';

export const HABIT_STREAK_MILESTONES: readonly { at: number; xp: number }[] = [
  { at: 7, xp: 50 },
  { at: 30, xp: 200 },
  { at: 100, xp: 500 },
  { at: 365, xp: 1500 },
];

/** XP for a streak that has just reached exactly `streak` occurrences, or `null`. */
export function streakMilestoneXp(streak: number): number | null {
  return HABIT_STREAK_MILESTONES.find((milestone) => milestone.at === streak)?.xp ?? null;
}

export interface HabitXpInput {
  kind: HabitKind;
  difficulty: Difficulty;
  targetValue: number;
  /** The logged value (1 for a plain tick). */
  value: number;
  /** Consecutive active days ending the day *before* the log's date (global streak). */
  streakDays: number;
}

/** What was applied; stored in `xp_events.meta` so history can explain the number. */
export interface HabitXpBreakdown {
  amount: number;
  base: number;
  share: number;
  streakMultiplier: number;
  streakDays: number;
  difficulty: Difficulty;
}

export function computeHabitXp(input: HabitXpInput, rules: XpRules): HabitXpBreakdown {
  const base = rules.difficultyBase[input.difficulty];
  const share = progressShare(input.kind, input.targetValue, input.value);
  const multiplier = streakMultiplier(input.streakDays, rules);
  return {
    amount: Math.max(0, Math.round(base * share * multiplier)),
    base,
    share,
    streakMultiplier: multiplier,
    streakDays: input.streakDays,
    difficulty: input.difficulty,
  };
}

// ---- Freeze tokens (§4.3) --------------------------------------------------------------------

/** One global freeze per 7-day active streak, at most 3 held. */
export const GLOBAL_FREEZE_EVERY = 7;
export const GLOBAL_FREEZE_MAX = 3;
/** One freeze per 14 counted occurrences of a habit, at most 2 held. */
export const HABIT_FREEZE_EVERY = 14;
export const HABIT_FREEZE_MAX = 2;

/**
 * Is a new token earned now? Yes when the streak has just reached a positive multiple of `every`
 * and fewer than `max` tokens are held.
 */
export function earnsFreeze(streak: number, every: number, held: number, max: number): boolean {
  return streak > 0 && streak % every === 0 && held < max;
}
