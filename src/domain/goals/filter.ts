/**
 * Filtering, sorting and grouping of goals for the list, board and timeline views
 * (docs/features/goals.md "Goals page"). Pure functions over `GoalView`s.
 */
import type { Priority } from '../tasks/types';
import { normalizeName } from './match';
import { childrenByParent } from './tree';
import { GOAL_STATUSES, type Area, type Goal, type GoalSource, type GoalStatus } from './types';
import type { GoalView } from './view';

/** Area filter value that selects goals without an area. */
export const NO_AREA = 'none';

/** `current` = active, paused and completed; `all` also shows abandoned and archived goals. */
export type GoalStatusFilter = 'current' | 'all' | GoalStatus;
export const GOAL_STATUS_FILTERS = ['current', 'all', ...GOAL_STATUSES] as const;

export interface GoalFilter {
  /** Area id, `NO_AREA`, or `null` for any. */
  areaId: string | null;
  status: GoalStatusFilter;
  priority: Priority | null;
  /** `true` = only goals with a deadline, `false` = only goals without one. */
  hasDeadline: boolean | null;
  source: GoalSource | null;
  text: string;
}

export const DEFAULT_GOAL_FILTER: GoalFilter = {
  areaId: null,
  status: 'current',
  priority: null,
  hasDeadline: null,
  source: null,
  text: '',
};

export function isDefaultFilter(filter: GoalFilter): boolean {
  return (
    filter.areaId === DEFAULT_GOAL_FILTER.areaId &&
    filter.status === DEFAULT_GOAL_FILTER.status &&
    filter.priority === DEFAULT_GOAL_FILTER.priority &&
    filter.hasDeadline === DEFAULT_GOAL_FILTER.hasDeadline &&
    filter.source === DEFAULT_GOAL_FILTER.source &&
    filter.text.trim() === ''
  );
}

function matchesStatus(status: GoalStatus, filter: GoalStatusFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'current') return status !== 'abandoned' && status !== 'archived';
  return status === filter;
}

export function filterGoals(views: readonly GoalView[], filter: GoalFilter): GoalView[] {
  const text = normalizeName(filter.text);
  return views.filter(({ goal }) => {
    if (!matchesStatus(goal.status, filter.status)) return false;
    if (filter.areaId !== null) {
      if (filter.areaId === NO_AREA ? goal.areaId !== null : goal.areaId !== filter.areaId) {
        return false;
      }
    }
    if (filter.priority !== null && goal.priority !== filter.priority) return false;
    if (filter.hasDeadline !== null && (goal.targetDate !== null) !== filter.hasDeadline) {
      return false;
    }
    if (filter.source !== null && goal.source !== filter.source) return false;
    return text === '' || normalizeName(goal.title).includes(text);
  });
}

export const GOAL_SORTS = ['manual', 'deadline', 'progress', 'priority'] as const;
export type GoalSort = (typeof GOAL_SORTS)[number];

const manual = (a: Goal, b: Goal): number =>
  a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

/** Goals with a deadline first (soonest first); undated ones keep their manual order. */
function compare(sort: GoalSort): (a: GoalView, b: GoalView) => number {
  switch (sort) {
    case 'manual':
      return (a, b) => manual(a.goal, b.goal);
    case 'deadline':
      return (a, b) => {
        if (a.goal.targetDate === b.goal.targetDate) return manual(a.goal, b.goal);
        if (a.goal.targetDate === null) return 1;
        if (b.goal.targetDate === null) return -1;
        return a.goal.targetDate.localeCompare(b.goal.targetDate);
      };
    case 'progress':
      return (a, b) => b.progress - a.progress || manual(a.goal, b.goal);
    case 'priority':
      return (a, b) => b.goal.priority - a.goal.priority || manual(a.goal, b.goal);
  }
}

export function sortViews(views: readonly GoalView[], sort: GoalSort): GoalView[] {
  return [...views].sort(compare(sort));
}

/** Open goals first, then completed ones, then the rest — used inside list groups. */
export const STATUS_RANK: Record<GoalStatus, number> = {
  active: 0,
  paused: 1,
  completed: 2,
  abandoned: 3,
  archived: 4,
};

/** The sorted goals of a view as a forest: roots plus each goal's children. */
export interface GoalForest {
  roots: GoalView[];
  children: Map<string, GoalView[]>;
}

/**
 * Builds the sub-goal hierarchy of the given views. A goal whose parent is not among them (it was
 * filtered out) becomes a root, so nothing the filter lets through disappears.
 */
export function buildForest(views: readonly GoalView[], sort: GoalSort): GoalForest {
  const flat = views.map((view) => ({ ...view.goal, view }));
  const kids = childrenByParent(flat);
  const ids = new Set(views.map((view) => view.goal.id));
  const order = compare(sort);

  const children = new Map<string, GoalView[]>();
  for (const [parentId, list] of kids) {
    children.set(parentId, list.map((item) => item.view).sort(order));
  }
  const roots = views
    .filter(({ goal }) => goal.parentGoalId === null || !ids.has(goal.parentGoalId))
    .sort(order);
  return { roots, children };
}

export type GoalGrouping = 'area' | 'status';

export interface GoalGroup {
  /** Stable key: the area id, `NO_AREA`, or the status. */
  key: string;
  areaId: string | null;
  status: GoalStatus | null;
  roots: GoalView[];
}

/**
 * Splits root goals into groups by area (in the areas' own order, "no area" last) or by status
 * (active → paused → completed → …). Empty groups are left out. Within an area, open goals come
 * before finished ones.
 */
export function groupRoots(
  roots: readonly GoalView[],
  by: GoalGrouping,
  areas: readonly Area[],
): GoalGroup[] {
  if (by === 'status') {
    return GOAL_STATUSES.map((status) => ({
      key: status,
      areaId: null,
      status,
      roots: roots.filter(({ goal }) => goal.status === status),
    })).filter((group) => group.roots.length > 0);
  }

  const known = new Set(areas.map((area) => area.id));
  const groups: GoalGroup[] = [...areas]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    .map((area) => ({
      key: area.id,
      areaId: area.id,
      status: null,
      roots: roots.filter(({ goal }) => goal.areaId === area.id),
    }));
  groups.push({
    key: NO_AREA,
    areaId: null,
    status: null,
    roots: roots.filter(({ goal }) => goal.areaId === null || !known.has(goal.areaId)),
  });
  return groups
    .map((group) => ({
      ...group,
      // Array.prototype.sort is stable: the chosen order survives inside each rank.
      roots: [...group.roots].sort(
        (a, b) => STATUS_RANK[a.goal.status] - STATUS_RANK[b.goal.status],
      ),
    }))
    .filter((group) => group.roots.length > 0);
}

/** Board columns (docs/features/goals.md: Active / Paused / Completed). */
export const BOARD_COLUMNS = [
  'active',
  'paused',
  'completed',
] as const satisfies readonly GoalStatus[];

export function boardColumn(views: readonly GoalView[], status: GoalStatus): GoalView[] {
  return views.filter(({ goal }) => goal.status === status);
}
