/**
 * Goal hierarchy: sub-goals nest under a parent goal (`parent_goal_id`).
 * Pure helpers over an already-loaded list of goals.
 */
import type { Goal } from './types';

type TreeGoal = Pick<Goal, 'id' | 'parentGoalId' | 'sortOrder' | 'createdAt'>;

export const bySortOrder = (a: TreeGoal, b: TreeGoal): number =>
  a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

/** Direct children per parent id. A parent that is not in the list makes its children roots. */
export function childrenByParent<T extends TreeGoal>(goals: readonly T[]): Map<string, T[]> {
  const ids = new Set(goals.map((goal) => goal.id));
  const map = new Map<string, T[]>();
  for (const goal of goals) {
    if (goal.parentGoalId === null || !ids.has(goal.parentGoalId)) continue;
    const list = map.get(goal.parentGoalId) ?? [];
    list.push(goal);
    map.set(goal.parentGoalId, list);
  }
  for (const list of map.values()) list.sort(bySortOrder);
  return map;
}

/** Goals with no parent in the list, in manual order. */
export function rootGoals<T extends TreeGoal>(goals: readonly T[]): T[] {
  const ids = new Set(goals.map((goal) => goal.id));
  return goals
    .filter((goal) => goal.parentGoalId === null || !ids.has(goal.parentGoalId))
    .sort(bySortOrder);
}

/** Every goal below `id`, at any depth (the goal itself is not included). */
export function descendantIds(goals: readonly TreeGoal[], id: string): Set<string> {
  const children = childrenByParent(goals);
  const result = new Set<string>();
  const stack = [id];
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    for (const child of children.get(next) ?? []) {
      if (result.has(child.id)) continue;
      result.add(child.id);
      stack.push(child.id);
    }
  }
  return result;
}

/** A goal may not become its own parent, nor a child of one of its descendants. */
export function canSetParent(
  goals: readonly TreeGoal[],
  goalId: string,
  parentId: string | null,
): boolean {
  if (parentId === null) return true;
  if (parentId === goalId) return false;
  return !descendantIds(goals, goalId).has(parentId);
}

/** Ancestors from the top-most down to the direct parent (the goal itself is not included). */
export function ancestorsOf(goals: readonly TreeGoal[], id: string): TreeGoal[] {
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  const chain: TreeGoal[] = [];
  const seen = new Set<string>([id]);
  for (
    let parent = byId.get(id)?.parentGoalId ?? null;
    parent !== null && !seen.has(parent);
    parent = byId.get(parent)?.parentGoalId ?? null
  ) {
    const goal = byId.get(parent);
    if (!goal) break;
    seen.add(parent);
    chain.unshift(goal);
  }
  return chain;
}

export interface FlatGoal<T> {
  item: T;
  depth: number;
}

/** Depth-first flattening with depth, for indented lists. Cycles cannot loop forever. */
export function flattenTree<T extends TreeGoal>(goals: readonly T[]): FlatGoal<T>[] {
  const children = childrenByParent(goals);
  const result: FlatGoal<T>[] = [];
  const seen = new Set<string>();

  function visit(goal: T, depth: number): void {
    if (seen.has(goal.id)) return;
    seen.add(goal.id);
    result.push({ item: goal, depth });
    for (const child of children.get(goal.id) ?? []) visit(child, depth + 1);
  }

  for (const root of rootGoals(goals)) visit(root, 0);
  return result;
}
