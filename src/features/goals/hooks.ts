/**
 * Query hooks for the goal screens. Everything the list, board and timeline show comes from ONE
 * snapshot query (goals, milestones, areas and the numbers derived from tasks), so switching
 * views — or opening a goal — never hits the database again.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getRepos } from '@/db/instance';
import type { Area, Goal, MetricLog, Milestone } from '@/domain/goals/types';
import type { DatedAmount } from '@/domain/goals/stats';
import type { GoalView } from '@/domain/goals/view';
import type { TaskNode } from '@/domain/tasks/types';
import { systemTimeZone } from '@/services/clock';
import { GOALS_ROOT } from '@/services/queryInvalidation';
import { useSettingsStore } from '../settings/store';
import { useSetting } from '../settings/hooks';
import { useToday } from '../tasks/useToday';
import { loadGoalsSnapshot, type GoalsSnapshot } from './load';

export const goalKeys = {
  snapshot: (...deps: unknown[]) => [GOALS_ROOT, 'snapshot', ...deps] as const,
  tasks: (goalId: string) => [GOALS_ROOT, 'tasks', goalId] as const,
  metricLogs: (goalId: string) => [GOALS_ROOT, 'metric-logs', goalId] as const,
  stats: (goalId: string) => [GOALS_ROOT, 'stats', goalId] as const,
};

/** Everything the Goals screens need. `undefined` until the first load finishes. */
export function useGoalsSnapshot(): GoalsSnapshot | undefined {
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const dayStart = useSetting('general.day_start_hour');
  const difficultyBase = useSetting('xp.difficulty_base');
  return useQuery({
    queryKey: goalKeys.snapshot(today, weekStart, dayStart, difficultyBase),
    queryFn: () =>
      loadGoalsSnapshot(getRepos(), {
        settings: useSettingsStore.getState().settings,
        today,
        timeZone: systemTimeZone(),
      }),
    placeholderData: keepPreviousData,
  }).data;
}

/** Views of every live goal, in manual order. */
export function useGoalViews(): GoalView[] | undefined {
  const snapshot = useGoalsSnapshot();
  return useMemo(
    () =>
      snapshot
        ? snapshot.goals.flatMap((goal) => {
            const view = snapshot.views.get(goal.id);
            return view ? [view] : [];
          })
        : undefined,
    [snapshot],
  );
}

/** One goal's view; `undefined` while loading, `null` if it does not exist (or was deleted). */
export function useGoalView(id: string): GoalView | null | undefined {
  const snapshot = useGoalsSnapshot();
  if (!snapshot) return undefined;
  return snapshot.views.get(id) ?? null;
}

export function useAreas(): Area[] {
  return useGoalsSnapshot()?.areas ?? [];
}

export function useGoalMilestones(goalId: string): Milestone[] {
  const snapshot = useGoalsSnapshot();
  return useMemo(
    () =>
      snapshot
        ? snapshot.milestones
            .filter((milestone) => milestone.goalId === goalId)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
        : [],
    [snapshot, goalId],
  );
}

/** A goal in the shape small chips and pickers need. */
export interface GoalRef {
  id: string;
  title: string;
  color: string | null;
  icon: string | null;
  status: Goal['status'];
}

/**
 * Id → goal, for the goal chip on task rows (no extra query: it reads the shared snapshot).
 * Keyed on the goals array, which keeps its identity while the goals themselves are unchanged, so
 * finishing a task does not re-render every row's chip.
 */
export function useGoalRefs(): ReadonlyMap<string, GoalRef> {
  const goals = useGoalsSnapshot()?.goals;
  return useMemo(
    () =>
      new Map(
        (goals ?? []).map((goal) => [
          goal.id,
          {
            id: goal.id,
            title: goal.title,
            color: goal.color,
            icon: goal.icon,
            status: goal.status,
          },
        ]),
      ),
    [goals],
  );
}

/** Goals a task can still be linked to (active and paused), in manual order. */
export function useLinkableGoals(): Goal[] {
  const goals = useGoalsSnapshot()?.goals;
  return useMemo(
    () => (goals ?? []).filter((goal) => goal.status === 'active' || goal.status === 'paused'),
    [goals],
  );
}

/** Open and done top-level tasks of a goal, with subtasks. */
export function useGoalTasks(goalId: string): TaskNode[] | undefined {
  return useQuery({
    queryKey: goalKeys.tasks(goalId),
    queryFn: () => getRepos().tasks.listForGoal(goalId),
    placeholderData: keepPreviousData,
  }).data;
}

export function useMetricLogs(goalId: string): MetricLog[] {
  return (
    useQuery({
      queryKey: goalKeys.metricLogs(goalId),
      queryFn: () => getRepos().goals.listMetricLogs(goalId),
    }).data ?? []
  );
}

export interface GoalStats {
  xp: DatedAmount[];
  done: DatedAmount[];
}

/** XP and finished-task counts per day for the Stats tab. */
export function useGoalStats(goalId: string): GoalStats | undefined {
  return useQuery({
    queryKey: goalKeys.stats(goalId),
    queryFn: async (): Promise<GoalStats> => {
      const { goals } = getRepos();
      const [xp, done] = await Promise.all([
        goals.xpByDate(goalId),
        goals.doneCountsByDate(goalId),
      ]);
      return { xp, done };
    },
    placeholderData: keepPreviousData,
  }).data;
}
