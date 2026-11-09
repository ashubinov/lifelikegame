import { z } from 'zod';
import {
  HABIT_KINDS,
  HABIT_LOG_STATUSES,
  HABIT_SOURCES,
  scheduleSchema,
  type Habit,
  type HabitLog,
} from '@/domain/habits/types';
import { DIFFICULTIES } from '@/domain/tasks/types';
import { bool01, jsonColumn } from './common';

export const habitRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  kind: z.enum(HABIT_KINDS),
  target_value: z.number(),
  schedule: jsonColumn(scheduleSchema),
  difficulty: z.enum(DIFFICULTIES),
  goal_id: z.string().nullable(),
  skill_id: z.string().nullable(),
  reminder_time: z.string().nullable(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  freeze_tokens: z.number().int(),
  active: bool01,
  source: z.enum(HABIT_SOURCES),
  proposal_id: z.string().nullable(),
  sort_order: z.number(),
  start_date: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
  deleted_at: z.string().nullable(),
});

export type HabitRow = z.infer<typeof habitRowSchema>;

export function mapHabitRow(row: HabitRow): Habit {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    kind: row.kind,
    targetValue: row.target_value,
    schedule: row.schedule,
    difficulty: row.difficulty,
    goalId: row.goal_id,
    skillId: row.skill_id,
    reminderTime: row.reminder_time,
    color: row.color,
    icon: row.icon,
    freezeTokens: row.freeze_tokens,
    active: row.active,
    source: row.source,
    proposalId: row.proposal_id,
    sortOrder: row.sort_order,
    // Rows from before the column existed (or written by hand) start on the day they were made.
    startDate: row.start_date ?? row.created_at.slice(0, 10),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    deletedAt: row.deleted_at,
  };
}

export const habitLogRowSchema = z.object({
  id: z.string(),
  habit_id: z.string(),
  date: z.string(),
  value: z.number(),
  status: z.enum(HABIT_LOG_STATUSES),
  note: z.string().nullable(),
  created_at: z.string(),
});

export type HabitLogRow = z.infer<typeof habitLogRowSchema>;

export function mapHabitLogRow(row: HabitLogRow): HabitLog {
  return {
    id: row.id,
    habitId: row.habit_id,
    date: row.date,
    value: row.value,
    status: row.status,
    note: row.note,
    createdAt: row.created_at,
  };
}
