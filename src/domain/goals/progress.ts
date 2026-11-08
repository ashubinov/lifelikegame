/**
 * Goal progress (docs/features/goals.md "Progress modes").
 *
 * Four modes:
 *  - `tasks`:      Σ weight(done tasks) / Σ weight(all non-cancelled tasks), where the weight is the
 *                  task's base XP by difficulty. Subtasks count through their parents only.
 *  - `milestones`: done milestones / all milestones.
 *  - `metric`:     (current − start) / (target − start), clamped to 0..1. A target below the start
 *                  works too (e.g. losing weight).
 *  - `manual`:     a slider the user sets.
 *
 * A goal may roll its sub-goals up into its own progress (`includeSubgoals`).
 * Everything here is pure; callers pass already-loaded rows.
 */
import { SIZE_FACTOR } from '../gamification/goals';
import type { Difficulty } from '../tasks/types';
import type { Goal, GoalSize, GoalStatus } from './types';

export const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1);

/** A ratio plus whether there was anything to measure it against. */
export interface Progress {
  /** 0..1 */
  value: number;
  /** `false` when the mode has no data yet (no tasks, no milestones, no metric range). */
  hasData: boolean;
}

export const NO_PROGRESS: Progress = { value: 0, hasData: false };

/** Done / total task counts and their difficulty weights. */
export interface TaskStats {
  done: number;
  total: number;
  weightDone: number;
  weightTotal: number;
}

export function emptyTaskStats(): TaskStats {
  return { done: 0, total: 0, weightDone: 0, weightTotal: 0 };
}

/** Weight of one task in a goal: its base XP by difficulty, never below 1. */
export function taskWeight(difficulty: Difficulty, base: Record<Difficulty, number>): number {
  return Math.max(1, base[difficulty]);
}

export function tasksProgress(stats: TaskStats): Progress {
  if (stats.total === 0 || stats.weightTotal <= 0) return NO_PROGRESS;
  return { value: clamp01(stats.weightDone / stats.weightTotal), hasData: true };
}

export function milestonesProgress(done: number, total: number): Progress {
  if (total <= 0) return NO_PROGRESS;
  return { value: clamp01(done / total), hasData: true };
}

/** `(current − start) / (target − start)`; works for decreasing targets too. */
export function metricProgress(
  start: number | null,
  target: number | null,
  current: number | null,
): Progress {
  if (start === null || target === null || current === null) return NO_PROGRESS;
  const span = target - start;
  if (span === 0) return NO_PROGRESS;
  return { value: clamp01((current - start) / span), hasData: true };
}

export function manualProgress(value: number | null): Progress {
  return { value: clamp01(value ?? 0), hasData: true };
}

export interface OwnProgressInput {
  goal: Pick<
    Goal,
    'progressMode' | 'metricStart' | 'metricTarget' | 'metricCurrent' | 'manualProgress'
  >;
  tasks: TaskStats;
  milestones: { done: number; total: number };
}

/** The goal's own progress in its chosen mode, ignoring sub-goals. */
export function ownProgress({ goal, tasks, milestones }: OwnProgressInput): Progress {
  switch (goal.progressMode) {
    case 'tasks':
      return tasksProgress(tasks);
    case 'milestones':
      return milestonesProgress(milestones.done, milestones.total);
    case 'metric':
      return metricProgress(goal.metricStart, goal.metricTarget, goal.metricCurrent);
    case 'manual':
      return manualProgress(goal.manualProgress);
  }
}

// ---- Roll-up of sub-goals -------------------------------------------------------------

export interface RollupNode {
  id: string;
  parentId: string | null;
  status: GoalStatus;
  size: GoalSize;
  includeSubgoals: boolean;
  own: Progress;
}

/** Abandoned and archived sub-goals no longer count towards their parent. */
function countsForParent(status: GoalStatus): boolean {
  return status !== 'abandoned' && status !== 'archived';
}

/**
 * The final progress of every goal. A completed goal is 100%. A goal with `includeSubgoals`
 * averages its eligible sub-goals, weighted by size (and its own progress too, if it has any of its
 * own data); otherwise the goal's own progress is used. Parent links that point outside the set (or
 * form a cycle) are ignored.
 */
export function rollupProgress(nodes: readonly RollupNode[]): Map<string, number> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, RollupNode[]>();
  for (const node of nodes) {
    if (node.parentId === null || !byId.has(node.parentId)) continue;
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }

  const result = new Map<string, number>();
  const visiting = new Set<string>();

  function valueOf(node: RollupNode): number {
    const known = result.get(node.id);
    if (known !== undefined) return known;
    if (node.status === 'completed') {
      result.set(node.id, 1);
      return 1;
    }
    if (visiting.has(node.id)) return node.own.value;
    visiting.add(node.id);

    const eligible = (children.get(node.id) ?? []).filter((child) => countsForParent(child.status));
    let value = node.own.value;
    if (node.includeSubgoals && eligible.length > 0) {
      const members = eligible.map((child) => ({
        value: valueOf(child),
        weight: SIZE_FACTOR[child.size],
      }));
      if (node.own.hasData) members.push({ value: node.own.value, weight: SIZE_FACTOR[node.size] });
      const total = members.reduce((sum, member) => sum + member.weight, 0);
      value = clamp01(
        members.reduce((sum, member) => sum + member.value * member.weight, 0) / total,
      );
    }

    visiting.delete(node.id);
    result.set(node.id, value);
    return value;
  }

  for (const node of nodes) valueOf(node);
  return result;
}
