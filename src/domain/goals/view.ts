/**
 * Turns loaded rows into what the Goals screens show: progress (with roll-up), pace, next
 * milestone, task counts. Pure — repositories only fetch the rows.
 */
import type { Difficulty } from '../tasks/types';
import { diffDays, type LogicalDate } from '../time';
import { computePace, type Pace } from './pace';
import {
  emptyTaskStats,
  ownProgress,
  rollupProgress,
  taskWeight,
  type Progress,
  type TaskStats,
} from './progress';
import type { Goal, Milestone } from './types';

/** One group of tasks: top-level, not deleted, not cancelled. */
export interface TaskStatRow {
  goalId: string;
  milestoneId: string | null;
  done: boolean;
  difficulty: Difficulty;
  count: number;
}

/** Open tasks of a goal planned for today / for the rest of the current week. */
export interface PlannedRow {
  goalId: string;
  today: number;
  week: number;
}

export interface AggregatedStats {
  byGoal: Map<string, TaskStats>;
  byMilestone: Map<string, TaskStats>;
}

/** Sums task rows per goal and per milestone, weighting each task by its difficulty. */
export function aggregateTaskStats(
  rows: readonly TaskStatRow[],
  difficultyBase: Record<Difficulty, number>,
): AggregatedStats {
  const byGoal = new Map<string, TaskStats>();
  const byMilestone = new Map<string, TaskStats>();

  const add = (map: Map<string, TaskStats>, key: string, row: TaskStatRow): void => {
    const stats = map.get(key) ?? emptyTaskStats();
    const weight = taskWeight(row.difficulty, difficultyBase) * row.count;
    stats.total += row.count;
    stats.weightTotal += weight;
    if (row.done) {
      stats.done += row.count;
      stats.weightDone += weight;
    }
    map.set(key, stats);
  };

  for (const row of rows) {
    add(byGoal, row.goalId, row);
    if (row.milestoneId !== null) add(byMilestone, row.milestoneId, row);
  }
  return { byGoal, byMilestone };
}

export interface GoalView {
  goal: Goal;
  /** Final progress, 0..1 (completed goals are 1, sub-goals rolled up when asked for). */
  progress: number;
  /** Progress from the goal's own mode, before any roll-up. */
  own: Progress;
  /** `null` for goals without a deadline, and for goals that are not active. */
  pace: Pace | null;
  /** Whole days until the target date (negative = passed); `null` without a target date. */
  daysLeft: number | null;
  milestonesDone: number;
  milestonesTotal: number;
  /** The first milestone still open, by manual order. */
  nextMilestone: Milestone | null;
  tasks: TaskStats;
  plannedToday: number;
  plannedWeek: number;
  /** Progress reached 100% on a goal that is still open: suggest completing it. */
  readyToComplete: boolean;
}

export interface GoalViewInput {
  goals: readonly Goal[];
  milestones: readonly Milestone[];
  taskRows: readonly TaskStatRow[];
  planned: readonly PlannedRow[];
  today: LogicalDate;
  difficultyBase: Record<Difficulty, number>;
}

export interface BuildOptions {
  /** Maps an ISO timestamp to its logical date (needs the day-start hour and time zone). */
  toLogicalDate: (iso: string) => LogicalDate;
}

export function buildGoalViews(input: GoalViewInput, options: BuildOptions): Map<string, GoalView> {
  const { goals, milestones, taskRows, planned, today, difficultyBase } = input;
  const stats = aggregateTaskStats(taskRows, difficultyBase);
  const plannedByGoal = new Map(planned.map((row) => [row.goalId, row]));

  const milestonesByGoal = new Map<string, Milestone[]>();
  for (const milestone of milestones) {
    const list = milestonesByGoal.get(milestone.goalId) ?? [];
    list.push(milestone);
    milestonesByGoal.set(milestone.goalId, list);
  }
  for (const list of milestonesByGoal.values()) list.sort(byOrder);

  const owns = new Map<string, Progress>();
  for (const goal of goals) {
    const own = milestonesByGoal.get(goal.id) ?? [];
    owns.set(
      goal.id,
      ownProgress({
        goal,
        tasks: stats.byGoal.get(goal.id) ?? emptyTaskStats(),
        milestones: { done: own.filter((m) => m.status === 'done').length, total: own.length },
      }),
    );
  }

  const rolled = rollupProgress(
    goals.map((goal) => ({
      id: goal.id,
      parentId: goal.parentGoalId,
      status: goal.status,
      size: goal.size,
      includeSubgoals: goal.includeSubgoals,
      own: owns.get(goal.id) ?? { value: 0, hasData: false },
    })),
  );

  const views = new Map<string, GoalView>();
  for (const goal of goals) {
    const own = owns.get(goal.id) ?? { value: 0, hasData: false };
    const progress = rolled.get(goal.id) ?? own.value;
    const list = milestonesByGoal.get(goal.id) ?? [];
    const open = goal.status === 'active' || goal.status === 'paused';
    const startDate = goal.startDate ?? options.toLogicalDate(goal.createdAt);
    const row = plannedByGoal.get(goal.id);

    views.set(goal.id, {
      goal,
      progress,
      own,
      pace:
        goal.status === 'active'
          ? computePace({ startDate, targetDate: goal.targetDate, progress, today })
          : null,
      daysLeft: goal.targetDate === null ? null : diffDays(today, goal.targetDate),
      milestonesDone: list.filter((m) => m.status === 'done').length,
      milestonesTotal: list.length,
      nextMilestone: list.find((m) => m.status === 'open') ?? null,
      tasks: stats.byGoal.get(goal.id) ?? emptyTaskStats(),
      plannedToday: row?.today ?? 0,
      plannedWeek: row?.week ?? 0,
      readyToComplete: open && progress >= 1,
    });
  }
  return views;
}

function byOrder(a: Milestone, b: Milestone): number {
  return a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);
}

/** A task-count summary for one milestone: `{ done, total, progress }`. */
export function milestoneTaskProgress(stats: TaskStats | undefined): {
  done: number;
  total: number;
  progress: number;
} {
  if (!stats || stats.total === 0) return { done: 0, total: 0, progress: 0 };
  return {
    done: stats.done,
    total: stats.total,
    progress: stats.weightTotal > 0 ? stats.weightDone / stats.weightTotal : 0,
  };
}
