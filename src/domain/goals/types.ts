/**
 * Goal, milestone and area domain types plus input validation
 * (docs/02-data-model.md "Life areas, goals, milestones", docs/features/goals.md).
 */
import { z } from 'zod';
import type { Priority } from '../tasks/types';
import { isLogicalDate, type LogicalDate } from '../time';

export const GOAL_STATUSES = ['active', 'paused', 'completed', 'abandoned', 'archived'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const GOAL_SIZES = ['small', 'medium', 'large', 'epic'] as const;
export type GoalSize = (typeof GOAL_SIZES)[number];

export const PROGRESS_MODES = ['tasks', 'milestones', 'metric', 'manual'] as const;
export type ProgressMode = (typeof PROGRESS_MODES)[number];

export const GOAL_SOURCES = ['user', 'ai'] as const;
export type GoalSource = (typeof GOAL_SOURCES)[number];

export const MILESTONE_STATUSES = ['open', 'done'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const DEFAULT_GOAL_SIZE: GoalSize = 'medium';
export const DEFAULT_PROGRESS_MODE: ProgressMode = 'tasks';
export const DEFAULT_GOAL_PRIORITY: Priority = 1;

export const MAX_TITLE_LENGTH = 200;
export const MAX_AREA_NAME_LENGTH = 60;
export const MAX_METRIC_UNIT_LENGTH = 20;

/** A calm, desaturated palette for goals and areas (`#RRGGBB`). */
export const GOAL_COLORS = [
  '#6b8afd',
  '#4fb8a5',
  '#7bbf6a',
  '#d6a84a',
  '#e08a5a',
  '#d9667a',
  '#a073d8',
  '#8a94a6',
] as const;

export interface Area {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Goal {
  id: string;
  parentGoalId: string | null;
  areaId: string | null;
  title: string;
  description: string | null;
  why: string | null;
  status: GoalStatus;
  priority: Priority;
  size: GoalSize;
  progressMode: ProgressMode;
  metricUnit: string | null;
  metricStart: number | null;
  metricTarget: number | null;
  metricCurrent: number | null;
  manualProgress: number | null;
  /** Average the sub-goals into this goal's progress (`goal.include_subgoals`). */
  includeSubgoals: boolean;
  startDate: LogicalDate | null;
  targetDate: LogicalDate | null;
  completedAt: string | null;
  color: string | null;
  icon: string | null;
  notePath: string | null;
  source: GoalSource;
  proposalId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Milestone {
  id: string;
  goalId: string;
  title: string;
  description: string | null;
  sortOrder: number;
  status: MilestoneStatus;
  dueDate: LogicalDate | null;
  completedAt: string | null;
  /** Overrides the size-based XP (docs/04-gamification.md §1.4). */
  xpReward: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface MetricLog {
  id: string;
  goalId: string;
  value: number;
  note: string | null;
  loggedAt: string;
}

// ---- Validation ---------------------------------------------------------------------

const logicalDate = z.string().refine(isLogicalDate, 'Expected a real date as YYYY-MM-DD');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected #RRGGBB');
const priority = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const finite = z.number().refine(Number.isFinite, 'Expected a finite number');

const title = z.string().trim().min(1, 'Title is required').max(MAX_TITLE_LENGTH);
/** Free text that may be cleared: an empty string becomes `null`. */
const optionalText = z
  .string()
  .nullable()
  .transform((value) => (value === null || value.trim() === '' ? null : value));

const editableGoalFields = {
  title,
  description: optionalText,
  why: optionalText,
  areaId: z.string().nullable(),
  parentGoalId: z.string().nullable(),
  priority,
  size: z.enum(GOAL_SIZES),
  progressMode: z.enum(PROGRESS_MODES),
  metricUnit: z.string().trim().max(MAX_METRIC_UNIT_LENGTH).nullable(),
  metricStart: finite.nullable(),
  metricTarget: finite.nullable(),
  metricCurrent: finite.nullable(),
  manualProgress: z.number().min(0).max(1).nullable(),
  includeSubgoals: z.boolean(),
  startDate: logicalDate.nullable(),
  targetDate: logicalDate.nullable(),
  color: hexColor.nullable(),
  icon: z.string().min(1).max(40).nullable(),
};

/**
 * Fields a user can change on an existing goal. `status` is deliberately absent: completing and
 * re-opening award and revert XP, so status changes have their own actions.
 */
export const goalPatchSchema = z.object(editableGoalFields).partial().strict();
export type GoalPatch = z.input<typeof goalPatchSchema>;

export const newGoalSchema = z
  .object({
    ...editableGoalFields,
    source: z.enum(GOAL_SOURCES),
    proposalId: z.string().nullable(),
  })
  .partial()
  .required({ title: true })
  .strict();
export type NewGoalInput = z.input<typeof newGoalSchema>;

const editableMilestoneFields = {
  title,
  description: optionalText,
  dueDate: logicalDate.nullable(),
  xpReward: z.number().int().min(0).max(100_000).nullable(),
};

export const milestonePatchSchema = z.object(editableMilestoneFields).partial().strict();
export type MilestonePatch = z.input<typeof milestonePatchSchema>;

export const newMilestoneSchema = z
  .object(editableMilestoneFields)
  .partial()
  .required({ title: true })
  .strict();
export type NewMilestoneInput = z.input<typeof newMilestoneSchema>;

const areaName = z.string().trim().min(1, 'Name is required').max(MAX_AREA_NAME_LENGTH);

export const newAreaSchema = z
  .object({
    name: areaName,
    color: hexColor.nullable(),
    icon: z.string().min(1).max(40).nullable(),
  })
  .partial()
  .required({ name: true })
  .strict();
export type NewAreaInput = z.input<typeof newAreaSchema>;

export const areaPatchSchema = z
  .object({
    name: areaName,
    color: hexColor.nullable(),
    icon: z.string().min(1).max(40).nullable(),
  })
  .partial()
  .strict();
export type AreaPatch = z.input<typeof areaPatchSchema>;

export const metricLogSchema = z.object({
  value: finite,
  note: z.string().trim().max(500).nullable().optional(),
});
export type MetricLogInput = z.input<typeof metricLogSchema>;

// ---- Small predicates ---------------------------------------------------------------

/** Goals the user is working on (or has put on hold). */
export function isOpenGoal(goal: Pick<Goal, 'status'>): boolean {
  return goal.status === 'active' || goal.status === 'paused';
}

/** Only active and paused goals can be completed. */
export function canComplete(goal: Pick<Goal, 'status'>): boolean {
  return isOpenGoal(goal);
}

/** `start ≤ target` whenever both are set. */
export function hasValidDates(
  startDate: LogicalDate | null,
  targetDate: LogicalDate | null,
): boolean {
  return startDate === null || targetDate === null || startDate <= targetDate;
}
