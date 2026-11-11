/**
 * The achievement criteria DSL (docs/features/achievements.md), validated with zod.
 *
 * The AI may only create achievements that parse with `criteriaSchema`: unknown node types,
 * unknown keys, filters a metric does not understand and absurdly deep or large trees are rejected.
 */
import { z } from 'zod';
import { DIFFICULTIES } from '../tasks/types';
import { FILTER_KEYS, METRICS, METRIC_NAMES, type FilterKey, type MetricName } from './metrics';

export const MAX_CRITERIA_DEPTH = 4;
export const MAX_CRITERIA_NODES = 30;
export const GOAL_SIZES = ['small', 'medium', 'large', 'epic'] as const;
export type GoalSizeName = (typeof GOAL_SIZES)[number];
export const REVIEW_TYPES = ['daily', 'weekly', 'monthly'] as const;

const id = z.string().trim().min(1).max(100);
const threshold = z.number().min(0).max(1_000_000_000);

export const metricFilterSchema = z
  .object({
    goalId: id,
    skillId: id,
    treeId: id,
    areaId: id,
    tag: z.string().trim().min(1).max(100),
    difficulty: z.enum(DIFFICULTIES),
    habitId: id,
    type: z.enum(REVIEW_TYPES),
  })
  .partial()
  .strict();
export type MetricFilter = z.infer<typeof metricFilterSchema>;

export const metricWindowSchema = z.union([
  z.object({ days: z.number().int().min(1).max(3660) }).strict(),
  z.object({ period: z.enum(['day', 'week', 'month']) }).strict(),
]);
export type MetricWindow = z.infer<typeof metricWindowSchema>;

export type StreakScope = 'global' | 'any_habit' | { habitId: string };

export type Criteria =
  | {
      type: 'metric';
      metric: MetricName;
      gte: number;
      filter?: MetricFilter | undefined;
      window?: MetricWindow | undefined;
    }
  | { type: 'streak'; scope: StreakScope; gte: number; which?: 'current' | 'best' | undefined }
  | { type: 'level'; gte: number }
  | { type: 'skill_level'; skillId: string; gte: number }
  | {
      type: 'skill_mastered';
      skillId?: string | undefined;
      treeId?: string | undefined;
      count?: number | 'all' | undefined;
    }
  | {
      type: 'goal_completed';
      goalId?: string | undefined;
      filter?: { areaId?: string | undefined; size?: GoalSizeName | undefined } | undefined;
    }
  | { type: 'milestone_completed'; milestoneId: string }
  | { type: 'all'; of: Criteria[] }
  | { type: 'any'; of: Criteria[] }
  | { type: 'manual' };

export type CriteriaType = Criteria['type'];
export const CRITERIA_TYPES: readonly CriteriaType[] = [
  'metric',
  'streak',
  'level',
  'skill_level',
  'skill_mastered',
  'goal_completed',
  'milestone_completed',
  'all',
  'any',
  'manual',
];

const node: z.ZodType<Criteria> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z
      .object({
        type: z.literal('metric'),
        metric: z.enum(METRIC_NAMES),
        gte: threshold,
        filter: metricFilterSchema.optional(),
        window: metricWindowSchema.optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('streak'),
        scope: z.union([
          z.literal('global'),
          z.literal('any_habit'),
          z.object({ habitId: id }).strict(),
        ]),
        gte: threshold,
        which: z.enum(['current', 'best']).optional(),
      })
      .strict(),
    z.object({ type: z.literal('level'), gte: threshold }).strict(),
    z.object({ type: z.literal('skill_level'), skillId: id, gte: threshold }).strict(),
    z
      .object({
        type: z.literal('skill_mastered'),
        skillId: id.optional(),
        treeId: id.optional(),
        count: z.union([z.number().int().min(1).max(10_000), z.literal('all')]).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('goal_completed'),
        goalId: id.optional(),
        filter: z
          .object({ areaId: id.optional(), size: z.enum(GOAL_SIZES).optional() })
          .strict()
          .optional(),
      })
      .strict(),
    z.object({ type: z.literal('milestone_completed'), milestoneId: id }).strict(),
    z.object({ type: z.literal('all'), of: z.array(node).min(1).max(20) }).strict(),
    z.object({ type: z.literal('any'), of: z.array(node).min(1).max(20) }).strict(),
    z.object({ type: z.literal('manual') }).strict(),
  ]),
);

/** Semantic checks a plain shape cannot express. Returns human-readable (English) problems. */
export function criteriaProblems(criteria: Criteria): string[] {
  const problems: string[] = [];
  let nodes = 0;

  const visit = (current: Criteria, depth: number, isRoot: boolean): void => {
    nodes += 1;
    if (depth > MAX_CRITERIA_DEPTH) {
      problems.push(`nesting deeper than ${String(MAX_CRITERIA_DEPTH)}`);
    }
    switch (current.type) {
      case 'metric': {
        const def = METRICS[current.metric];
        for (const key of Object.keys(current.filter ?? {}) as FilterKey[]) {
          if (!FILTER_KEYS.includes(key)) continue;
          if (current.filter?.[key] !== undefined && !def.filters.includes(key)) {
            problems.push(`metric "${current.metric}" does not accept the filter "${key}"`);
          }
        }
        if (current.window && !def.windowable) {
          problems.push(`metric "${current.metric}" does not accept a window`);
        }
        if (!current.window && def.windowRequired) {
          problems.push(`metric "${current.metric}" needs a window`);
        }
        break;
      }
      case 'skill_mastered': {
        const given = Number(current.skillId !== undefined) + Number(current.treeId !== undefined);
        if (given !== 1) problems.push('skill_mastered needs exactly one of skillId and treeId');
        if (current.skillId !== undefined && current.count !== undefined) {
          problems.push('skill_mastered with skillId takes no count');
        }
        break;
      }
      case 'all':
      case 'any':
        for (const child of current.of) visit(child, depth + 1, false);
        break;
      case 'manual':
        if (!isRoot) problems.push('"manual" is only allowed as the whole criteria');
        break;
      default:
        break;
    }
  };

  visit(criteria, 1, true);
  if (nodes > MAX_CRITERIA_NODES) problems.push(`more than ${String(MAX_CRITERIA_NODES)} nodes`);
  return problems;
}

/** The DSL schema: shape first, then the semantic checks. */
export const criteriaSchema: z.ZodType<Criteria> = node.superRefine((value, ctx) => {
  for (const message of criteriaProblems(value)) ctx.addIssue({ code: 'custom', message });
});

export function parseCriteria(value: unknown): Criteria {
  return criteriaSchema.parse(value);
}

export function safeParseCriteria(value: unknown): Criteria | null {
  const result = criteriaSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const MANUAL_CRITERIA: Criteria = { type: 'manual' };

/** Every leaf of the tree, depth-first. */
export function leavesOf(criteria: Criteria): Exclude<Criteria, { type: 'all' | 'any' }>[] {
  if (criteria.type === 'all' || criteria.type === 'any') {
    return criteria.of.flatMap((child) => leavesOf(child));
  }
  return [criteria];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Repairs two shapes models often send for AI-proposed criteria before they are validated:
 * the whole object encoded as a JSON string, and a metric written as the node type
 * (`{ type: "tasks_completed", gte: 10 }` instead of `{ type: "metric", metric: "tasks_completed", … }`).
 * Anything else is returned unchanged, so the strict schema still decides what is valid.
 */
export function normalizeCriteriaInput(value: unknown): unknown {
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text.startsWith('{')) return value;
    try {
      return normalizeCriteriaInput(JSON.parse(text) as unknown);
    } catch {
      return value;
    }
  }
  if (!isRecord(value)) return value;
  const { type, ...rest } = value;
  if (type === 'all' || type === 'any') {
    return Array.isArray(rest.of)
      ? { ...value, of: rest.of.map((child) => normalizeCriteriaInput(child)) }
      : value;
  }
  if (typeof type === 'string' && (METRIC_NAMES as readonly string[]).includes(type)) {
    return { type: 'metric', metric: type, ...rest };
  }
  return value;
}
