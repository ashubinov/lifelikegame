/**
 * XP for milestones and goals (docs/04-gamification.md §1.4).
 *
 * - Milestone completed: `50 × sizeFactor(goal.size)`; a milestone's own `xp_reward` overrides it.
 * - Goal completed: a fixed amount by size (100 / 250 / 500 / 1000 by default).
 * - An abandoned goal gives nothing and takes nothing away.
 */
import type { GoalSize } from '../goals/types';

/** `sizeFactor`: small 1, medium 1.5, large 2, epic 3. Also weights sub-goals in a roll-up. */
export const SIZE_FACTOR: Record<GoalSize, number> = {
  small: 1,
  medium: 1.5,
  large: 2,
  epic: 3,
};

export const DEFAULT_MILESTONE_BASE_XP = 50;

export const DEFAULT_GOAL_COMPLETION_XP: Record<GoalSize, number> = {
  small: 100,
  medium: 250,
  large: 500,
  epic: 1000,
};

/** XP for finishing a milestone of a goal of `size`. An explicit reward wins. */
export function milestoneXp(
  size: GoalSize,
  xpReward: number | null,
  base: number = DEFAULT_MILESTONE_BASE_XP,
): number {
  if (xpReward !== null) return Math.max(0, Math.round(xpReward));
  return Math.max(0, Math.round(base * SIZE_FACTOR[size]));
}

/** XP for finishing a goal of `size`. */
export function goalCompletionXp(
  size: GoalSize,
  table: Record<GoalSize, number> = DEFAULT_GOAL_COMPLETION_XP,
): number {
  return Math.max(0, Math.round(table[size]));
}
