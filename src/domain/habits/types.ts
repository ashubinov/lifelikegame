/**
 * Habit domain types and input validation (docs/02-data-model.md "Habits",
 * docs/features/habits.md).
 */
import { z } from 'zod';
import { DIFFICULTIES, type Difficulty } from '../tasks/types';
import { isLogicalDate, type LogicalDate } from '../time';

export const HABIT_KINDS = ['boolean', 'count', 'duration'] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];

export const HABIT_LOG_STATUSES = ['done', 'partial', 'skipped', 'frozen'] as const;
export type HabitLogStatus = (typeof HABIT_LOG_STATUSES)[number];

export const HABIT_SOURCES = ['user', 'ai'] as const;
export type HabitSource = (typeof HABIT_SOURCES)[number];

export const MAX_HABIT_TITLE_LENGTH = 200;
/** A count or duration log at or above this share of the target is a "partial" that may keep the streak. */
export const PARTIAL_STREAK_SHARE = 0.5;

const logicalDate = z.string().refine(isLogicalDate, 'Expected a real date as YYYY-MM-DD');
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected #RRGGBB');

/** `{type:'daily'}` · weekdays · N times per week · every N days (docs/02-data-model.md). */
export const scheduleSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily') }),
  z.object({
    type: z.literal('weekdays'),
    /** ISO weekdays, Monday = 1 … Sunday = 7. */
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
  }),
  z.object({ type: z.literal('times_per_week'), n: z.number().int().min(1).max(7) }),
  z.object({
    type: z.literal('every_n_days'),
    n: z.number().int().min(2).max(365),
    anchor_date: logicalDate,
  }),
]);
export type HabitSchedule = z.output<typeof scheduleSchema>;
export type HabitScheduleType = HabitSchedule['type'];
export const SCHEDULE_TYPES: readonly HabitScheduleType[] = [
  'daily',
  'weekdays',
  'times_per_week',
  'every_n_days',
];

export interface Habit {
  id: string;
  title: string;
  description: string | null;
  kind: HabitKind;
  /** Count / minutes needed per occurrence (always 1 for boolean habits). */
  targetValue: number;
  schedule: HabitSchedule;
  difficulty: Difficulty;
  goalId: string | null;
  skillId: string | null;
  /** `HH:mm`. */
  reminderTime: string | null;
  color: string | null;
  icon: string | null;
  /** Streak freezes this habit holds (max 2, docs/04-gamification.md §4.3). */
  freezeTokens: number;
  active: boolean;
  source: HabitSource;
  proposalId: string | null;
  sortOrder: number;
  /** First day the habit is expected; nothing before it counts. */
  startDate: LogicalDate;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
}

export interface HabitLog {
  id: string;
  habitId: string;
  date: LogicalDate;
  value: number;
  status: HabitLogStatus;
  note: string | null;
  createdAt: string;
}

/** What streak, rate and schedule maths need to know about a habit. */
export type HabitCore = Pick<Habit, 'schedule' | 'startDate' | 'kind' | 'targetValue'>;

/** A log reduced to what the maths needs. */
export type LogCore = Pick<HabitLog, 'status' | 'value'>;
export type LogMap = ReadonlyMap<LogicalDate, LogCore>;

// ---- Validation ----------------------------------------------------------------------------

const title = z.string().trim().min(1, 'Title is required').max(MAX_HABIT_TITLE_LENGTH);

const editableFields = {
  title,
  description: z.string().nullable(),
  kind: z.enum(HABIT_KINDS),
  targetValue: z.number().positive().max(100_000),
  schedule: scheduleSchema,
  difficulty: z.enum(DIFFICULTIES),
  goalId: z.string().nullable(),
  skillId: z.string().nullable(),
  reminderTime: timeOfDay.nullable(),
  color: hexColor.nullable(),
  icon: z.string().min(1).max(40).nullable(),
  startDate: logicalDate,
};

export const habitPatchSchema = z.object(editableFields).partial().strict();
export type HabitPatch = z.input<typeof habitPatchSchema>;

export const newHabitSchema = z
  .object({
    ...editableFields,
    source: z.enum(HABIT_SOURCES),
    proposalId: z.string().nullable(),
  })
  .partial()
  .required({ title: true })
  .strict();
export type NewHabitInput = z.input<typeof newHabitSchema>;

/** A boolean habit always has a target of 1. */
export function normalizeTarget(kind: HabitKind, target: number | undefined): number {
  if (kind === 'boolean') return 1;
  return target !== undefined && target > 0 ? target : 1;
}

export function isCountable(kind: HabitKind): boolean {
  return kind !== 'boolean';
}

/** Whether a schedule is counted per week (the streak is in weeks) rather than per occurrence. */
export function isWeeklyTarget(
  schedule: HabitSchedule,
): schedule is { type: 'times_per_week'; n: number } {
  return schedule.type === 'times_per_week';
}
