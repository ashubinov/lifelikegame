/**
 * Task domain types and input validation (docs/02-data-model.md "Tasks",
 * docs/features/today-and-tasks.md).
 */
import { z } from 'zod';
import { MAX_TASK_SKILLS, skillLinkSchema } from '../skills/types';
import { isLogicalDate, type LogicalDate } from '../time';

export const DIFFICULTIES = ['trivial', 'easy', 'medium', 'hard', 'epic'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_SOURCES = ['user', 'ai', 'recurrence'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

/** 0 low · 1 normal (default) · 2 high · 3 critical. Quick-add: p1 → 3, p2 → 2, p3 → 0. */
export const PRIORITIES = [0, 1, 2, 3] as const;
export type Priority = (typeof PRIORITIES)[number];
export const DEFAULT_PRIORITY: Priority = 1;

/** Subtasks default to the cheapest difficulty (docs/04-gamification.md §1.1). */
export const DEFAULT_SUBTASK_DIFFICULTY: Difficulty = 'trivial';

/** Subtasks nest one level deep: a task or a subtask, never a subtask of a subtask. */
export const MAX_TASK_DEPTH = 2;

export const MAX_TITLE_LENGTH = 500;
export const MAX_TAG_LENGTH = 50;

export interface Task {
  id: string;
  parentTaskId: string | null;
  goalId: string | null;
  milestoneId: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  difficulty: Difficulty;
  xpOverride: number | null;
  estimateMinutes: number | null;
  scheduledDate: LogicalDate | null;
  /** `HH:mm`. */
  scheduledTime: string | null;
  durationMinutes: number | null;
  dueDate: LogicalDate | null;
  /** Raw recurrence JSON; typed and used from M3. */
  recurrence: string | null;
  recurrenceParentId: string | null;
  completedAt: string | null;
  completedDate: LogicalDate | null;
  rolloverCount: number;
  source: TaskSource;
  proposalId: string | null;
  notePath: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  tags: string[];
}

/** A top-level task together with its subtasks. */
export interface TaskNode extends Task {
  children: Task[];
}

// ---- Validation ----------------------------------------------------------------------

const logicalDate = z.string().refine(isLogicalDate, 'Expected a real date as YYYY-MM-DD');
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');

/** Strips a leading `#`, collapses spaces, drops duplicates (case-insensitive). */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const name = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH).trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

const title = z.string().trim().min(1, 'Title is required').max(MAX_TITLE_LENGTH);
const difficulty = z.enum(DIFFICULTIES);
const priority = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

const editableFields = {
  title,
  description: z.string().nullable(),
  priority,
  difficulty,
  xpOverride: z.number().int().min(0).max(100_000).nullable(),
  estimateMinutes: z.number().int().min(1).max(1440).nullable(),
  scheduledDate: logicalDate.nullable(),
  scheduledTime: timeOfDay.nullable(),
  durationMinutes: z.number().int().min(1).max(1440).nullable(),
  dueDate: logicalDate.nullable(),
  goalId: z.string().nullable(),
  milestoneId: z.string().nullable(),
  tags: z.array(z.string()).transform(normalizeTags),
};

/**
 * Fields a user can change on an existing task. `status` is deliberately absent: completing
 * and un-completing award and revert XP, so they have their own actions.
 */
export const taskPatchSchema = z.object(editableFields).partial().strict();
export type TaskPatch = z.input<typeof taskPatchSchema>;

export const newTaskSchema = z
  .object({
    ...editableFields,
    parentTaskId: z.string().nullable(),
    source: z.enum(TASK_SOURCES),
    proposalId: z.string().nullable(),
    /** Skills the task feeds (docs/04-gamification.md §1.2); `weight` defaults to 1. */
    skills: z.array(skillLinkSchema).max(MAX_TASK_SKILLS),
  })
  .partial()
  .required({ title: true })
  .strict();
export type NewTaskInput = z.input<typeof newTaskSchema>;
export type ValidNewTask = z.output<typeof newTaskSchema>;

/** Task-level rule (invariant 3 and 7): a time needs a date to mean anything. */
export function sanitizeSchedule<
  T extends { scheduledDate?: string | null; scheduledTime?: string | null },
>(value: T): T {
  if (value.scheduledDate === null && value.scheduledTime) return { ...value, scheduledTime: null };
  return value;
}

// ---- Small predicates ---------------------------------------------------------------

export function isOpenStatus(status: TaskStatus): boolean {
  return status === 'todo' || status === 'in_progress';
}

export function isOpen(task: Pick<Task, 'status'>): boolean {
  return isOpenStatus(task.status);
}

export function isSubtask(task: Pick<Task, 'parentTaskId'>): boolean {
  return task.parentTaskId !== null;
}

/** Subtask counts for the `2/5` chip. Cancelled subtasks are ignored. */
export function subtaskProgress(children: readonly Pick<Task, 'status'>[]): {
  done: number;
  total: number;
} {
  const counted = children.filter((child) => child.status !== 'cancelled');
  return { done: counted.filter((child) => child.status === 'done').length, total: counted.length };
}

/** After this many carry-overs the UI gently suggests breaking the task up. */
export const ROLLOVER_HINT_THRESHOLD = 3;

export function needsBreakdownHint(task: Pick<Task, 'rolloverCount' | 'status'>): boolean {
  return isOpen(task) && task.rolloverCount >= ROLLOVER_HINT_THRESHOLD;
}
