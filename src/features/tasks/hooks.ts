/**
 * Query hooks for the task screens. Data is loaded through repositories; the lists shown on
 * Today / Upcoming / Inbox are all derived from ONE query of the open tasks, so switching
 * between those tabs never hits the database again.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getRepos } from '@/db/instance';
import { sortTasks, matchesText, type TaskFilter, type TaskSort } from '@/domain/tasks/filter';
import type { TaskNode } from '@/domain/tasks/types';
import {
  buildInbox,
  buildTodayView,
  groupUpcoming,
  remainingToday,
  type DayGroup,
  type TodayView,
} from '@/domain/tasks/views';
import type { LogicalDate } from '@/domain/time';
import { PROGRESS_ROOT, TASKS_ROOT } from '@/services/queryInvalidation';
import { getRecurrenceService } from './actions';
import type { SeriesInfo } from './recurrenceService';
import { useToday } from './useToday';

export const taskKeys = {
  overview: (date: LogicalDate) => [TASKS_ROOT, 'overview', date] as const,
  all: (filter: TaskFilter) => [TASKS_ROOT, 'all', filter] as const,
  detail: (id: string) => [TASKS_ROOT, 'detail', id] as const,
  tags: [TASKS_ROOT, 'tags'] as const,
  series: (id: string) => [TASKS_ROOT, 'series', id] as const,
  xpBySource: (ids: readonly string[]) => [PROGRESS_ROOT, 'task-xp', ...ids] as const,
};

export interface TasksOverview {
  /** Every open top-level task with its subtasks (any date). */
  open: TaskNode[];
  /** Top-level tasks finished on the current logical date. */
  doneToday: TaskNode[];
}

/**
 * Open tasks and today's finished tasks in ONE query, so a task that was just completed leaves
 * the first list and enters the second in the same render (the Today screen relies on it to
 * animate the completion), and Today / Upcoming / Inbox never hit the database again when
 * switching tabs.
 */
export function useTasksOverview(): TasksOverview | undefined {
  const today = useToday();
  return useQuery({
    queryKey: taskKeys.overview(today),
    queryFn: async (): Promise<TasksOverview> => {
      const { tasks } = getRepos();
      const [open, doneToday] = await Promise.all([
        tasks.listOpenTopLevel(),
        tasks.listCompletedOn(today),
      ]);
      return { open, doneToday };
    },
    placeholderData: keepPreviousData,
  }).data;
}

/** The Today screen's sections. `undefined` until the first load finishes. */
export function useTodayView(): TodayView | undefined {
  const today = useToday();
  const overview = useTasksOverview();
  return useMemo(
    () => (overview ? buildTodayView(overview.open, overview.doneToday, today) : undefined),
    [overview, today],
  );
}

export function useUpcoming(): DayGroup[] | undefined {
  const today = useToday();
  const overview = useTasksOverview();
  return useMemo(
    () => (overview ? groupUpcoming(overview.open, today) : undefined),
    [overview, today],
  );
}

export function useInbox(): TaskNode[] | undefined {
  const overview = useTasksOverview();
  return useMemo(() => (overview ? buildInbox(overview.open) : undefined), [overview]);
}

/** Tasks still to do today (overdue included), for the sidebar badge. */
export function useRemainingToday(): number {
  const view = useTodayView();
  return view ? remainingToday(view) : 0;
}

/** The "All tasks" table: structured filters in SQL, then text filter and sorting in JS. */
export function useAllTasks(filter: TaskFilter, sort: TaskSort): TaskNode[] | undefined {
  const rows = useQuery({
    queryKey: taskKeys.all(filter),
    queryFn: () => getRepos().tasks.search(filter),
    placeholderData: keepPreviousData,
  }).data;
  return useMemo(() => {
    if (!rows) return undefined;
    const matching = filter.text.trim()
      ? rows.filter((task) => matchesText(task, filter.text))
      : rows;
    return sortTasks(matching, sort);
  }, [rows, filter.text, sort]);
}

/** One task with its subtasks; `undefined` while loading, `null` if it does not exist. */
export function useTaskNode(id: string | null): TaskNode | null | undefined {
  return useQuery({
    queryKey: taskKeys.detail(id ?? ''),
    enabled: id !== null,
    queryFn: async (): Promise<TaskNode | null> => {
      if (id === null) return null;
      const repos = getRepos();
      const task = await repos.tasks.get(id);
      return task?.deletedAt === null
        ? { ...task, children: await repos.tasks.listChildren(id) }
        : null;
    },
  }).data;
}

/** Tag names used by live tasks (for suggestions and the filter). */
export function useUsedTags(): string[] {
  return (
    useQuery({ queryKey: taskKeys.tags, queryFn: () => getRepos().tasks.listUsedTags() }).data ?? []
  );
}

/** Real XP earned per finished task, shown next to each item in "Done today". */
export function useTaskXp(ids: readonly string[]): ReadonlyMap<string, number> {
  const data = useQuery({
    queryKey: taskKeys.xpBySource(ids),
    enabled: ids.length > 0,
    queryFn: () => getRepos().xp.profileXpBySource('task', ids),
    placeholderData: keepPreviousData,
  }).data;
  return data ?? new Map<string, number>();
}

/** The recurring series a task belongs to (as an instance or the template); `null` if none. */
export function useTaskSeries(id: string): SeriesInfo | null | undefined {
  return useQuery({
    queryKey: taskKeys.series(id),
    queryFn: () => getRecurrenceService().getSeries(id),
  }).data;
}
