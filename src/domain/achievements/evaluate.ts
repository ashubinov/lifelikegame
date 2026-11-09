/**
 * The pure achievement evaluator (docs/features/achievements.md "Evaluation engine").
 *
 * Evaluation is split in two so the data layer stays out of the maths:
 *  1. `collectRequirements` lists what has to be measured (a metric with a filter and window, a
 *     streak, a skill level, …); the engine measures it and builds a `Measurements` map;
 *  2. `evaluate` combines the measurements into `met` and `progress`.
 */
import type { Criteria, MetricFilter, MetricWindow, StreakScope } from './dsl';
import type { MetricName } from './metrics';
import { METRICS } from './metrics';

export type Requirement =
  | { kind: 'metric'; metric: MetricName; filter: MetricFilter; window: MetricWindow | null }
  | { kind: 'streak'; scope: StreakScope; which: 'current' | 'best' }
  | { kind: 'level' }
  | { kind: 'skill_level'; skillId: string }
  | { kind: 'skill_mastered'; skillId: string | null; treeId: string | null; all: boolean }
  | { kind: 'goal_completed'; goalId: string | null; areaId: string | null; size: string | null }
  | { kind: 'milestone_completed'; milestoneId: string };

/** A measured value. `target` is supplied by the measurement when it depends on data. */
export interface Measured {
  current: number;
  target?: number;
}
export type Measurements = ReadonlyMap<string, Measured>;

export type Leaf = Exclude<Criteria, { type: 'all' | 'any' | 'manual' }>;

/** JSON with sorted keys, so equal requirements always give equal keys. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function requirementKey(requirement: Requirement): string {
  return stable(requirement);
}

export function requirementOf(leaf: Leaf): Requirement {
  switch (leaf.type) {
    case 'metric':
      return {
        kind: 'metric',
        metric: leaf.metric,
        filter: leaf.filter ?? {},
        window: leaf.window ?? null,
      };
    case 'streak':
      return { kind: 'streak', scope: leaf.scope, which: leaf.which ?? 'best' };
    case 'level':
      return { kind: 'level' };
    case 'skill_level':
      return { kind: 'skill_level', skillId: leaf.skillId };
    case 'skill_mastered':
      return {
        kind: 'skill_mastered',
        skillId: leaf.skillId ?? null,
        treeId: leaf.treeId ?? null,
        all: leaf.count === 'all',
      };
    case 'goal_completed':
      return {
        kind: 'goal_completed',
        goalId: leaf.goalId ?? null,
        areaId: leaf.filter?.areaId ?? null,
        size: leaf.filter?.size ?? null,
      };
    case 'milestone_completed':
      return { kind: 'milestone_completed', milestoneId: leaf.milestoneId };
  }
}

function leafNodes(criteria: Criteria): Leaf[] {
  switch (criteria.type) {
    case 'all':
    case 'any':
      return criteria.of.flatMap(leafNodes);
    case 'manual':
      return [];
    default:
      return [criteria];
  }
}

export function collectRequirements(criteria: Criteria): Requirement[] {
  const seen = new Set<string>();
  const result: Requirement[] = [];
  for (const leaf of leafNodes(criteria)) {
    const requirement = requirementOf(leaf);
    const key = requirementKey(requirement);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(requirement);
  }
  return result;
}

/** Event types that can change the value of a requirement. */
export function triggersOfRequirement(requirement: Requirement): readonly string[] {
  switch (requirement.kind) {
    case 'metric':
      return METRICS[requirement.metric].triggers;
    case 'streak':
      return [
        'task.completed',
        'task.uncompleted',
        'habit.logged',
        'habit.log_cleared',
        'day.closed',
      ];
    case 'level':
      return ['level.up'];
    case 'skill_level':
      return ['skill.level_up', 'skill.unlocked', 'skills.changed'];
    case 'skill_mastered':
      return ['skill.mastered', 'skills.changed'];
    case 'goal_completed':
      return ['goal.completed', 'goal.reopened'];
    case 'milestone_completed':
      return ['milestone.completed', 'milestone.reopened'];
  }
}

/** Event types that can change the outcome of a whole criteria tree. */
export function triggersOf(criteria: Criteria): Set<string> {
  const events = new Set<string>();
  for (const requirement of collectRequirements(criteria)) {
    for (const event of triggersOfRequirement(requirement)) events.add(event);
  }
  return events;
}

export interface EvalResult {
  met: boolean;
  /** 0..1, or `null` when there is nothing to show (a manual achievement). */
  progress: number | null;
  /** For leaves: the measured value and its target. For groups: progress in percent of 100. */
  current: number | null;
  target: number | null;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

function leafTarget(leaf: Leaf, measured: Measured | undefined): number {
  if (measured?.target !== undefined) return measured.target;
  switch (leaf.type) {
    case 'metric':
    case 'streak':
    case 'level':
    case 'skill_level':
      return leaf.gte;
    case 'skill_mastered':
      return typeof leaf.count === 'number' ? leaf.count : 1;
    case 'goal_completed':
    case 'milestone_completed':
      return 1;
  }
}

function evaluateLeaf(leaf: Leaf, measurements: Measurements): EvalResult {
  const measured = measurements.get(requirementKey(requirementOf(leaf)));
  const current = measured?.current ?? 0;
  const target = leafTarget(leaf, measured);
  // A target of 0 (for example "level ≥ 0") is met by definition; "all skills of an empty tree"
  // is never met: the measurement reports a target of 0 and a current of 0 for it.
  const emptyAll = leaf.type === 'skill_mastered' && leaf.count === 'all' && target === 0;
  const met = !emptyAll && current >= target;
  return {
    met,
    progress: emptyAll ? 0 : target <= 0 ? 1 : clamp01(current / target),
    current,
    target,
  };
}

export function evaluate(criteria: Criteria, measurements: Measurements): EvalResult {
  switch (criteria.type) {
    case 'manual':
      return { met: false, progress: null, current: null, target: null };
    case 'all':
    case 'any': {
      const results = criteria.of.map((child) => evaluate(child, measurements));
      const progresses = results.map((r) => r.progress ?? 0);
      const progress =
        criteria.type === 'all'
          ? progresses.reduce((a, b) => a + b, 0) / Math.max(1, progresses.length)
          : Math.max(0, ...progresses);
      const met =
        criteria.type === 'all' ? results.every((r) => r.met) : results.some((r) => r.met);
      return { met, progress: clamp01(progress), current: Math.round(progress * 100), target: 100 };
    }
    default:
      return evaluateLeaf(criteria, measurements);
  }
}

/** Every event type that can change any requirement (the engine ignores all other events). */
export const ALL_TRIGGER_EVENTS: ReadonlySet<string> = new Set([
  ...Object.values(METRICS).flatMap((metric) => metric.triggers),
  'task.completed',
  'task.uncompleted',
  'habit.logged',
  'habit.log_cleared',
  'day.closed',
  'level.up',
  'skill.level_up',
  'skill.unlocked',
  'skill.mastered',
  'skills.changed',
  'goal.completed',
  'goal.reopened',
  'milestone.completed',
  'milestone.reopened',
]);
