/**
 * The "All tasks" filter and saved views (docs/features/today-and-tasks.md "Task lists outside
 * Today"). This module only describes the filter; the repository turns it into SQL.
 *
 * The goal filter arrived with M2; the skill filter joins in with M4.
 */
import { z } from 'zod';
import { isLogicalDate } from '../time';
import { DIFFICULTIES, TASK_SOURCES, type Difficulty, type Task } from './types';

const logicalDate = z.string().refine(isLogicalDate);

export const TASK_STATUS_FILTERS = ['open', 'done', 'cancelled', 'all'] as const;
export type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

/** `goalId` value that selects tasks that belong to no goal. */
export const NO_GOAL_FILTER = 'none';

export const taskFilterSchema = z.object({
  text: z.string().max(200),
  status: z.enum(TASK_STATUS_FILTERS),
  tag: z.string().max(50).nullable(),
  /** A goal id, `NO_GOAL_FILTER`, or `null` for any. Saved views from before M2 lack it. */
  goalId: z.string().min(1).nullable().default(null),
  difficulty: z.enum(DIFFICULTIES).nullable(),
  source: z.enum(TASK_SOURCES).nullable(),
  /** Inclusive range over `scheduled_date`. */
  dateFrom: logicalDate.nullable(),
  dateTo: logicalDate.nullable(),
});
export type TaskFilter = z.infer<typeof taskFilterSchema>;

export function defaultTaskFilter(): TaskFilter {
  return {
    text: '',
    status: 'open',
    tag: null,
    goalId: null,
    difficulty: null,
    source: null,
    dateFrom: null,
    dateTo: null,
  };
}

export const TASK_SORT_KEYS = ['scheduled', 'created', 'title', 'difficulty', 'completed'] as const;
export type TaskSortKey = (typeof TASK_SORT_KEYS)[number];
export type SortDirection = 'asc' | 'desc';

export interface TaskSort {
  key: TaskSortKey;
  direction: SortDirection;
}

export const MAX_SAVED_VIEWS = 30;

export const savedViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  filter: taskFilterSchema,
});
export type SavedView = z.infer<typeof savedViewSchema>;

/** `true` when the filter narrows anything beyond the default "open tasks". */
export function isDefaultFilter(filter: TaskFilter): boolean {
  const base = defaultTaskFilter();
  return (Object.keys(base) as (keyof TaskFilter)[]).every((key) => filter[key] === base[key]);
}

// ---- Text search and sorting (done in JS: SQLite only folds the case of ASCII letters) ----

export const DEFAULT_TASK_SORT: TaskSort = { key: 'created', direction: 'desc' };

/** Lower-case, `ё` → `е`, trimmed: the same folding the notes index will use (M6). */
export function foldText(text: string): string {
  return text.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
}

/** Case- and ё-insensitive match against the title and the tags. */
export function matchesText(task: Pick<Task, 'title' | 'tags'>, query: string): boolean {
  const needle = foldText(query);
  if (needle === '') return true;
  return (
    foldText(task.title).includes(needle) || task.tags.some((tag) => foldText(tag).includes(needle))
  );
}

const DIFFICULTY_RANK: Record<Difficulty, number> = {
  trivial: 0,
  easy: 1,
  medium: 2,
  hard: 3,
  epic: 4,
};

type SortableTask = Pick<
  Task,
  'title' | 'scheduledDate' | 'createdAt' | 'completedAt' | 'difficulty'
>;

function compareBy(key: TaskSortKey, a: SortableTask, b: SortableTask): number {
  switch (key) {
    case 'title':
      return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
    case 'difficulty':
      return DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty];
    case 'created':
      return a.createdAt.localeCompare(b.createdAt);
    case 'completed':
      return (a.completedAt ?? '').localeCompare(b.completedAt ?? '');
    case 'scheduled': {
      // Undated tasks always sink to the bottom, whatever the direction.
      return (a.scheduledDate ?? '').localeCompare(b.scheduledDate ?? '');
    }
  }
}

/** A new array sorted by `sort`. Ties keep the incoming order (stable). */
export function sortTasks<T extends SortableTask>(tasks: readonly T[], sort: TaskSort): T[] {
  const factor = sort.direction === 'asc' ? 1 : -1;
  return [...tasks].sort((a, b) => {
    if (sort.key === 'scheduled') {
      if (a.scheduledDate === null && b.scheduledDate !== null) return 1;
      if (a.scheduledDate !== null && b.scheduledDate === null) return -1;
    }
    return factor * compareBy(sort.key, a, b);
  });
}
