/**
 * Shapes shared by the XP ledger, the day summary and the activity log.
 * Kept in the domain so repositories, services and tests agree on them.
 */
import { z } from 'zod';

export const XP_REASONS = [
  'task',
  'subtask',
  'habit',
  'milestone',
  'goal',
  'achievement',
  'review',
  'focus',
  'streak_bonus',
  'penalty_overdue',
  'penalty_habit_miss',
  'skill_decay',
  'skill_resource',
  'manual',
  'proposal',
] as const;
export type XpReason = (typeof XP_REASONS)[number];

export interface XpEvent {
  id: string;
  amount: number;
  reason: XpReason;
  sourceType: string | null;
  sourceId: string | null;
  skillId: string | null;
  countsForProfile: boolean;
  logicalDate: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
  revertedAt: string | null;
}

/** Stored in `day_closures.summary` when a day is closed. */
export const daySummarySchema = z.object({
  tasksDone: z.number().int().min(0),
  xpEarned: z.number().int(),
  rolledOver: z.number().int().min(0),
  /** Profile XP removed by penalties when the day closed (hard / custom mode). */
  penaltyXp: z.number().int().min(0).default(0),
  /** What the penalties were for (M9); skill decay is not profile XP, so not in `penaltyXp`. */
  penalties: z
    .object({
      overdueTasks: z.number().int().min(0),
      overdueXp: z.number().int().min(0),
      missedHabits: z.number().int().min(0),
      habitXp: z.number().int().min(0),
      decayedSkills: z.number().int().min(0),
      decayXp: z.number().int().min(0),
    })
    .optional(),
  /** Habit logs with status `done` on that day. */
  habitsDone: z.number().int().min(0).default(0),
  /** Habits whose streak a freeze token protected when the day closed. */
  habitsFrozen: z.number().int().min(0).default(0),
  /** The global streak was protected by a freeze token: the day counts as active. */
  streakFrozen: z.boolean().default(false),
  /** Freeze tokens earned when the day closed (global + habits). */
  freezesEarned: z.number().int().min(0).default(0),
});
export type DaySummary = z.infer<typeof daySummarySchema>;
