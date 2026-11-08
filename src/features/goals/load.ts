/**
 * Loads everything the Goals screens derive their numbers from, in a handful of queries, and lets
 * the pure domain build the views. Shared by the query hooks and by the service (which needs the
 * same progress to suggest completing a goal).
 */
import type { Repositories, TxRepositories } from '@/db/instance';
import type { Area, Goal, Milestone } from '@/domain/goals/types';
import type { TaskStats } from '@/domain/goals/progress';
import {
  aggregateTaskStats,
  buildGoalViews,
  type GoalView,
  type PlannedRow,
  type TaskStatRow,
} from '@/domain/goals/view';
import type { Settings } from '@/domain/settings/schema';
import { endOfWeek, getLogicalDate, type LogicalDate } from '@/domain/time';

export interface GoalsSnapshot {
  goals: Goal[];
  milestones: Milestone[];
  areas: Area[];
  views: Map<string, GoalView>;
  /** Task counts per milestone, for the milestone checklist. */
  milestoneTasks: Map<string, TaskStats>;
}

export interface LoadContext {
  settings: Settings;
  today: LogicalDate;
  timeZone: string;
}

type Source = Pick<Repositories | TxRepositories, 'goals' | 'areas'>;

export async function loadGoalsSnapshot(repos: Source, ctx: LoadContext): Promise<GoalsSnapshot> {
  const { settings, today, timeZone } = ctx;
  const weekEnd = endOfWeek(today, settings['general.week_start']);
  const [goals, milestones, areas, taskRows, planned]: [
    Goal[],
    Milestone[],
    Area[],
    TaskStatRow[],
    PlannedRow[],
  ] = await Promise.all([
    repos.goals.listLive(),
    repos.goals.listAllMilestones(),
    repos.areas.list(),
    repos.goals.taskStatRows(),
    repos.goals.plannedRows(today, weekEnd),
  ]);

  const difficultyBase = settings['xp.difficulty_base'];
  const views = buildGoalViews(
    { goals, milestones, taskRows, planned, today, difficultyBase },
    {
      toLogicalDate: (iso) =>
        getLogicalDate(new Date(iso), settings['general.day_start_hour'], timeZone),
    },
  );
  return {
    goals,
    milestones,
    areas,
    views,
    milestoneTasks: aggregateTaskStats(taskRows, difficultyBase).byMilestone,
  };
}
