import { z } from 'zod';
import {
  GOAL_SIZES,
  GOAL_SOURCES,
  GOAL_STATUSES,
  MILESTONE_STATUSES,
  PROGRESS_MODES,
  type Area,
  type Goal,
  type MetricLog,
  type Milestone,
} from '@/domain/goals/types';
import { bool01 } from './common';

const priority = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

export const areaRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  sort_order: z.number(),
  archived_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export function mapAreaRow(row: z.infer<typeof areaRowSchema>): Area {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    sortOrder: row.sort_order,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const goalRowSchema = z.object({
  id: z.string(),
  parent_goal_id: z.string().nullable(),
  area_id: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  why: z.string().nullable(),
  status: z.enum(GOAL_STATUSES),
  priority,
  size: z.enum(GOAL_SIZES),
  progress_mode: z.enum(PROGRESS_MODES),
  metric_unit: z.string().nullable(),
  metric_start: z.number().nullable(),
  metric_target: z.number().nullable(),
  metric_current: z.number().nullable(),
  manual_progress: z.number().nullable(),
  include_subgoals: bool01,
  start_date: z.string().nullable(),
  target_date: z.string().nullable(),
  completed_at: z.string().nullable(),
  color: z.string().nullable(),
  icon: z.string().nullable(),
  note_path: z.string().nullable(),
  source: z.enum(GOAL_SOURCES),
  proposal_id: z.string().nullable(),
  sort_order: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export function mapGoalRow(row: z.infer<typeof goalRowSchema>): Goal {
  return {
    id: row.id,
    parentGoalId: row.parent_goal_id,
    areaId: row.area_id,
    title: row.title,
    description: row.description,
    why: row.why,
    status: row.status,
    priority: row.priority,
    size: row.size,
    progressMode: row.progress_mode,
    metricUnit: row.metric_unit,
    metricStart: row.metric_start,
    metricTarget: row.metric_target,
    metricCurrent: row.metric_current,
    manualProgress: row.manual_progress,
    includeSubgoals: row.include_subgoals,
    startDate: row.start_date,
    targetDate: row.target_date,
    completedAt: row.completed_at,
    color: row.color,
    icon: row.icon,
    notePath: row.note_path,
    source: row.source,
    proposalId: row.proposal_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export const milestoneRowSchema = z.object({
  id: z.string(),
  goal_id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  sort_order: z.number(),
  status: z.enum(MILESTONE_STATUSES),
  due_date: z.string().nullable(),
  completed_at: z.string().nullable(),
  xp_reward: z.number().int().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export function mapMilestoneRow(row: z.infer<typeof milestoneRowSchema>): Milestone {
  return {
    id: row.id,
    goalId: row.goal_id,
    title: row.title,
    description: row.description,
    sortOrder: row.sort_order,
    status: row.status,
    dueDate: row.due_date,
    completedAt: row.completed_at,
    xpReward: row.xp_reward,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export const metricLogRowSchema = z.object({
  id: z.string(),
  goal_id: z.string(),
  value: z.number(),
  note: z.string().nullable(),
  logged_at: z.string(),
});

export function mapMetricLogRow(row: z.infer<typeof metricLogRowSchema>): MetricLog {
  return {
    id: row.id,
    goalId: row.goal_id,
    value: row.value,
    note: row.note,
    loggedAt: row.logged_at,
  };
}
