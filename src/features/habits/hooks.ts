/**
 * Query hooks for the habit screens. ONE snapshot query feeds the grid, the detail page, Today's
 * checklist and the sidebar badge.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getRepos } from '@/db/instance';
import { remainingHabitsToday, type HabitView } from '@/domain/habits/view';
import { HABITS_ROOT } from '@/services/queryInvalidation';
import { useSetting } from '../settings/hooks';
import { useSettingsStore } from '../settings/store';
import { useToday } from '../tasks/useToday';
import { loadHabitsSnapshot, type HabitsSnapshot } from './load';

export const habitKeys = {
  snapshot: (...deps: unknown[]) => [HABITS_ROOT, 'snapshot', ...deps] as const,
};

/** All habits with their derived numbers. `undefined` until the first load finishes. */
export function useHabitsSnapshot(): HabitsSnapshot | undefined {
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const partial = useSetting('habits.partial_keeps_streak');
  return useQuery({
    queryKey: habitKeys.snapshot(today, weekStart, partial),
    queryFn: () => loadHabitsSnapshot(getRepos(), useSettingsStore.getState().settings, today),
    placeholderData: keepPreviousData,
  }).data;
}

/** One habit (archived ones too); `undefined` while loading, `null` if it does not exist. */
export function useHabitView(id: string): HabitView | null | undefined {
  const snapshot = useHabitsSnapshot();
  return useMemo(() => {
    if (!snapshot) return undefined;
    return [...snapshot.views, ...snapshot.archived].find((view) => view.habit.id === id) ?? null;
  }, [snapshot, id]);
}

/** Habits on today's checklist. */
export function useHabitsDueToday(): HabitView[] | undefined {
  const snapshot = useHabitsSnapshot();
  return useMemo(() => snapshot?.views.filter((view) => view.dueToday), [snapshot]);
}

/** Habits still to do today, for the sidebar badge. */
export function useHabitsRemainingToday(): number {
  const snapshot = useHabitsSnapshot();
  return snapshot ? remainingHabitsToday(snapshot.views) : 0;
}

/** Habits linked to a goal (its "Habits" tab). */
export function useGoalHabits(goalId: string): HabitView[] {
  const snapshot = useHabitsSnapshot();
  return useMemo(
    () => snapshot?.views.filter((view) => view.habit.goalId === goalId) ?? [],
    [snapshot, goalId],
  );
}
