import { z } from 'zod';
import { DIFFICULTIES, TASK_SOURCES, TASK_STATUSES, type Task } from '@/domain/tasks/types';

export const taskRowSchema = z.object({
  id: z.string(),
  parent_task_id: z.string().nullable(),
  goal_id: z.string().nullable(),
  milestone_id: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  status: z.enum(TASK_STATUSES),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  difficulty: z.enum(DIFFICULTIES),
  xp_override: z.number().int().nullable(),
  estimate_minutes: z.number().int().nullable(),
  scheduled_date: z.string().nullable(),
  scheduled_time: z.string().nullable(),
  duration_minutes: z.number().int().nullable(),
  due_date: z.string().nullable(),
  recurrence: z.string().nullable(),
  recurrence_parent_id: z.string().nullable(),
  completed_at: z.string().nullable(),
  completed_date: z.string().nullable(),
  rollover_count: z.number().int(),
  source: z.enum(TASK_SOURCES),
  proposal_id: z.string().nullable(),
  note_path: z.string().nullable(),
  sort_order: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export type TaskRow = z.infer<typeof taskRowSchema>;

export function mapTaskRow(row: TaskRow, tags: string[] = []): Task {
  return {
    id: row.id,
    parentTaskId: row.parent_task_id,
    goalId: row.goal_id,
    milestoneId: row.milestone_id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    difficulty: row.difficulty,
    xpOverride: row.xp_override,
    estimateMinutes: row.estimate_minutes,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    durationMinutes: row.duration_minutes,
    dueDate: row.due_date,
    recurrence: row.recurrence,
    recurrenceParentId: row.recurrence_parent_id,
    completedAt: row.completed_at,
    completedDate: row.completed_date,
    rolloverCount: row.rollover_count,
    source: row.source,
    proposalId: row.proposal_id,
    notePath: row.note_path,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    tags,
  };
}

export const taskTagRowSchema = z.object({ task_id: z.string(), name: z.string() });
export const tagRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
});
