/**
 * The proposal protocol (docs/ai/tools-and-proposals.md): the operations the agent may propose, as
 * zod schemas that are the single source for both validation and the JSON schemas sent to the
 * model. Nothing here touches the database; the applier (`services/ai/applyProposal.ts`) does.
 *
 * A *ref* is a temp id (`"$g1"`, chosen by the model, valid inside one proposal) or the real id of
 * an existing entity.
 */
import { z } from 'zod';
import { criteriaSchema, normalizeCriteriaInput, type Criteria } from '../achievements/dsl';
import {
  ACHIEVEMENT_CATEGORIES,
  MAX_ACHIEVEMENT_DESCRIPTION,
  MAX_ACHIEVEMENT_TITLE,
  MAX_XP_REWARD,
  RARITIES,
} from '../achievements/types';
import { GOAL_SIZES, PROGRESS_MODES } from '../goals/types';
import { HABIT_KINDS, scheduleSchema } from '../habits/types';
import { RESOURCE_KINDS } from '../skills/types';
import { DIFFICULTIES } from '../tasks/types';
import { isLogicalDate } from '../time';

/** At most this many operations in one proposal (ask the model to split bigger plans). */
export const MAX_OPERATIONS = 60;
export const MAX_TEMP_ID_LENGTH = 40;

const TEMP_ID = new RegExp(`^\\$[A-Za-z0-9_-]{1,${String(MAX_TEMP_ID_LENGTH)}}$`);

export function isTempId(ref: string): boolean {
  return TEMP_ID.test(ref);
}

// ---- Field building blocks ---------------------------------------------------------------

const date = z
  .string()
  .refine(isLogicalDate, 'Expected a real date as YYYY-MM-DD')
  .describe('YYYY-MM-DD');
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm')
  .describe('HH:mm');
const text = (max: number) => z.string().trim().max(max);
const title = (max = 200) => z.string().trim().min(1).max(max);
/** Models often send `null` for "not set". */
const optional = <T extends z.ZodType>(schema: T) => schema.nullish();
const ref = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('A temp id like "$g1" defined earlier in this proposal, or the id of an existing item');
const tempId = z
  .string()
  .trim()
  .regex(TEMP_ID, 'A temp id looks like "$g1": a dollar sign and up to 40 letters, digits, - or _')
  .describe('Your own id for this item, like "$g1". Other items refer to it.');
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const priority = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const difficulty = z
  .enum(DIFFICULTIES)
  .describe('trivial < easy < medium < hard < epic. Decides the XP.');

// ---- Item schemas (what a tool receives, without the `op` tag) --------------------------------

export const goalItem = z.object({
  tempId,
  title: title(),
  why: optional(text(2000)).describe('Why this matters to the user'),
  description: optional(text(4000)),
  areaName: optional(text(60)).describe('Life area, e.g. Career, Health, Learning'),
  size: z.enum(GOAL_SIZES).optional(),
  priority: priority.optional(),
  startDate: optional(date),
  targetDate: optional(date),
  progressMode: z.enum(PROGRESS_MODES).optional().describe('Default "tasks"'),
  metric: optional(
    z.object({
      unit: text(20),
      start: z.coerce.number(),
      target: z.coerce.number(),
    }),
  ).describe('Only for progressMode "metric", e.g. {unit:"km", start:0, target:21}'),
  parentRef: optional(ref).describe('Make this a sub-goal of another goal'),
});
export type GoalItem = z.infer<typeof goalItem>;

export const milestoneItem = z.object({
  tempId: optional(tempId),
  goalRef: ref,
  title: title(),
  dueDate: optional(date),
  order: optional(int(0, 1000)).describe('Position among the goal milestones, 1 = first'),
});
export type MilestoneItem = z.infer<typeof milestoneItem>;

export const skillRefItem = z.object({
  ref,
  weight: z.coerce.number().min(0.1).max(10).optional(),
});

export const taskItem = z.object({
  tempId: optional(tempId).describe('Only needed when a subtask refers to this task'),
  title: title(500).describe('Starts with a verb, concrete, up to 2 hours'),
  description: optional(text(4000)),
  difficulty: difficulty.optional(),
  priority: priority.optional(),
  estimateMinutes: optional(int(1, 1440)),
  scheduledDate: optional(date),
  scheduledTime: optional(time),
  dueDate: optional(date),
  goalRef: optional(ref),
  milestoneRef: optional(ref),
  skillRefs: optional(z.array(skillRefItem).max(8)),
  parentRef: optional(ref).describe('Make this a subtask of another task'),
});
export type TaskItem = z.infer<typeof taskItem>;

/** What the agent may change on an existing task. */
export const taskPatch = z.object({
  title: title(500).optional(),
  description: optional(text(4000)),
  difficulty: difficulty.optional(),
  priority: priority.optional(),
  estimateMinutes: optional(int(1, 1440)),
  scheduledDate: optional(date),
  scheduledTime: optional(time),
  dueDate: optional(date),
  goalId: optional(z.string().min(1)),
  milestoneId: optional(z.string().min(1)),
});
export type TaskPatchItem = z.infer<typeof taskPatch>;

export const taskUpdateItem = z.object({ taskId: z.string().min(1), patch: taskPatch });

export const taskStatusItem = z.object({
  taskId: z.string().min(1),
  status: z.literal('cancelled').describe('The agent can only cancel, never complete'),
});

export const habitItem = z.object({
  tempId: optional(tempId),
  title: title(),
  description: optional(text(2000)),
  kind: z.enum(HABIT_KINDS).optional().describe('boolean (default), count or duration'),
  target: optional(z.coerce.number().positive().max(100_000)).describe(
    'Count or minutes per occurrence; ignored for boolean habits',
  ),
  schedule: scheduleSchema
    .optional()
    .describe(
      'One of {type:"daily"}, {type:"weekdays",days:[1..7]}, {type:"times_per_week",n}, {type:"every_n_days",n,anchor_date}',
    ),
  difficulty: difficulty.optional(),
  goalRef: optional(ref),
  skillRef: optional(ref),
  reminderTime: optional(time),
});
export type HabitItem = z.infer<typeof habitItem>;

export const treeItem = z.object({
  tempId,
  name: title(120),
  description: optional(text(2000)),
  icon: optional(text(60)).describe('A lucide icon name such as "code" or "languages"'),
  goalRef: optional(ref),
});
export type TreeItem = z.infer<typeof treeItem>;

export const resourceItem = z.object({
  title: title(200),
  url: optional(text(2000)).describe('Only a real URL you are sure about'),
  kind: z.enum(RESOURCE_KINDS).optional(),
});

export const skillItem = z.object({
  tempId,
  treeRef: ref,
  name: title(120),
  description: optional(text(2000)),
  masteryCriteria: optional(text(500)).describe('One sentence: how to tell the skill is mastered'),
  maxLevel: optional(int(1, 100)),
  icon: optional(text(60)),
  resources: optional(z.array(resourceItem).max(5)),
});
export type SkillItem = z.infer<typeof skillItem>;

export const edgeItem = z.object({
  fromRef: ref.describe('The prerequisite skill'),
  toRef: ref.describe('The skill that needs it'),
  requiredLevel: optional(int(1, 100)),
});
export type EdgeItem = z.infer<typeof edgeItem>;

export const achievementItem = z.object({
  tempId: optional(tempId),
  title: title(MAX_ACHIEVEMENT_TITLE),
  description: text(MAX_ACHIEVEMENT_DESCRIPTION).default(''),
  icon: optional(text(60)).describe('A lucide icon name such as "trophy"'),
  rarity: z.enum(RARITIES),
  category: z.enum(ACHIEVEMENT_CATEGORIES).optional(),
  criteria: z
    .preprocess(normalizeCriteriaInput, z.unknown())
    .describe('A criteria DSL object, exactly as documented in the system prompt'),
  hidden: z.boolean().optional(),
  xpReward: optional(int(0, MAX_XP_REWARD)),
  goalRef: optional(ref),
  skillRef: optional(ref),
  treeRef: optional(ref),
});
export type AchievementItem = Omit<z.infer<typeof achievementItem>, 'criteria'> & {
  criteria: Criteria;
};

export const goalPatch = z.object({
  title: title().optional(),
  why: optional(text(2000)),
  description: optional(text(4000)),
  priority: priority.optional(),
  size: z.enum(GOAL_SIZES).optional(),
  startDate: optional(date),
  targetDate: optional(date),
});
export type GoalPatchItem = z.infer<typeof goalPatch>;

export const goalUpdateItem = z.object({ goalId: z.string().min(1), patch: goalPatch });

export const noteItem = z.object({
  path: z
    .string()
    .trim()
    .min(3)
    .max(240)
    .describe('Relative Markdown path inside the app notes folder, e.g. "Notes/Rust plan.md"'),
  content: z.string().max(60_000),
});
export type NoteItem = z.infer<typeof noteItem>;

export const memoryItem = z.object({
  add: optional(z.array(z.string().trim().min(1).max(200)).max(10)),
  remove: optional(z.array(z.string().trim().min(1).max(200)).max(10)),
});
export type MemoryItem = z.infer<typeof memoryItem>;

// ---- The operation union -------------------------------------------------------------------------

const tagged = <const T extends string, S extends z.ZodRawShape>(op: T, shape: S) =>
  z.object({ op: z.literal(op), ...shape });

export const operationSchema = z.discriminatedUnion('op', [
  tagged('create_area', { tempId: tempId.optional(), name: title(60) }),
  tagged('create_goal', goalItem.shape),
  tagged('create_milestone', milestoneItem.shape),
  tagged('create_task', taskItem.shape),
  tagged('update_task', taskUpdateItem.shape),
  tagged('set_task_status', taskStatusItem.shape),
  tagged('create_habit', habitItem.shape),
  tagged('create_skill_tree', treeItem.shape),
  tagged('create_skill', skillItem.shape),
  tagged('create_skill_edge', edgeItem.shape),
  tagged('create_achievement', achievementItem.shape),
  tagged('update_goal', goalUpdateItem.shape),
  tagged('create_note', noteItem.shape),
  tagged('memory_update', memoryItem.shape),
]);

/** One operation, with the criteria of achievements already validated. */
export type ProposalOperation = z.infer<typeof operationSchema>;
export type OperationKind = ProposalOperation['op'];

export const operationsSchema = z.array(operationSchema).max(MAX_OPERATIONS);

/** Validates stored or edited operations, including the criteria DSL of achievements. */
export function parseOperation(
  value: unknown,
): { ok: true; op: ProposalOperation } | { ok: false; error: string } {
  const parsed = operationSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: describeZodError(parsed.error) };
  if (parsed.data.op === 'create_achievement') {
    const criteria = criteriaSchema.safeParse(parsed.data.criteria);
    if (!criteria.success)
      return { ok: false, error: `criteria: ${describeZodError(criteria.error)}` };
    return { ok: true, op: { ...parsed.data, criteria: criteria.data } };
  }
  return { ok: true, op: parsed.data };
}

/** A short, model-readable description of a zod error. */
export function describeZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
}

// ---- References -------------------------------------------------------------------------------------

export type RefKind = 'goal' | 'milestone' | 'task' | 'habit' | 'tree' | 'skill' | 'area';

export interface RefUse {
  ref: string;
  kind: RefKind;
  /** Without it the operation makes no sense, so it is skipped when the ref is not applied. */
  required: boolean;
  /** Where in the operation, for error messages (`goalRef`, `skillRefs[0].ref`). */
  field: string;
}

/** The temp id (and kind) an operation introduces, if any. */
export function definedRef(op: ProposalOperation): { id: string; kind: RefKind } | undefined {
  switch (op.op) {
    case 'create_area':
      return op.tempId ? { id: op.tempId, kind: 'area' } : undefined;
    case 'create_goal':
      return { id: op.tempId, kind: 'goal' };
    case 'create_milestone':
      return op.tempId ? { id: op.tempId, kind: 'milestone' } : undefined;
    case 'create_task':
      return op.tempId ? { id: op.tempId, kind: 'task' } : undefined;
    case 'create_habit':
      return op.tempId ? { id: op.tempId, kind: 'habit' } : undefined;
    case 'create_skill_tree':
      return { id: op.tempId, kind: 'tree' };
    case 'create_skill':
      return { id: op.tempId, kind: 'skill' };
    default:
      return undefined;
  }
}

const CRITERIA_REF_KEYS: Readonly<Record<string, RefKind>> = {
  goalId: 'goal',
  skillId: 'skill',
  treeId: 'tree',
  milestoneId: 'milestone',
  habitId: 'habit',
  areaId: 'area',
};

/** Every id a criteria tree mentions, with the kind its key implies. */
export function criteriaRefs(criteria: unknown): { key: string; value: string; kind: RefKind }[] {
  const found: { key: string; value: string; kind: RefKind }[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
    } else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        const kind = CRITERIA_REF_KEYS[key];
        if (kind && typeof value === 'string') found.push({ key, value, kind });
        else visit(value);
      }
    }
  };
  visit(criteria);
  return found;
}

/** A copy of the criteria with every id passed through `map` (temp ids → real ids). */
export function mapCriteriaRefs(
  criteria: Criteria,
  map: (value: string, kind: RefKind) => string,
): Criteria {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (node && typeof node === 'object') {
      return Object.fromEntries(
        Object.entries(node).map(([key, value]) => {
          const kind = CRITERIA_REF_KEYS[key];
          return [key, kind && typeof value === 'string' ? map(value, kind) : visit(value)];
        }),
      );
    }
    return node;
  };
  return visit(criteria) as Criteria;
}

/** All refs an operation uses. */
export function operationRefs(op: ProposalOperation): RefUse[] {
  const uses: RefUse[] = [];
  const add = (
    value: string | null | undefined,
    kind: RefKind,
    required: boolean,
    field: string,
  ): void => {
    if (value) uses.push({ ref: value, kind, required, field });
  };
  switch (op.op) {
    case 'create_goal':
      add(op.parentRef, 'goal', false, 'parentRef');
      break;
    case 'create_milestone':
      add(op.goalRef, 'goal', true, 'goalRef');
      break;
    case 'create_task':
      add(op.goalRef, 'goal', false, 'goalRef');
      add(op.milestoneRef, 'milestone', false, 'milestoneRef');
      add(op.parentRef, 'task', true, 'parentRef');
      (op.skillRefs ?? []).forEach((link, index) => {
        add(link.ref, 'skill', false, `skillRefs[${String(index)}].ref`);
      });
      break;
    case 'update_task':
      add(op.taskId, 'task', true, 'taskId');
      add(op.patch.goalId, 'goal', false, 'patch.goalId');
      add(op.patch.milestoneId, 'milestone', false, 'patch.milestoneId');
      break;
    case 'set_task_status':
      add(op.taskId, 'task', true, 'taskId');
      break;
    case 'create_habit':
      add(op.goalRef, 'goal', false, 'goalRef');
      add(op.skillRef, 'skill', false, 'skillRef');
      break;
    case 'create_skill_tree':
      add(op.goalRef, 'goal', false, 'goalRef');
      break;
    case 'create_skill':
      add(op.treeRef, 'tree', true, 'treeRef');
      break;
    case 'create_skill_edge':
      add(op.fromRef, 'skill', true, 'fromRef');
      add(op.toRef, 'skill', true, 'toRef');
      break;
    case 'create_achievement':
      add(op.goalRef, 'goal', false, 'goalRef');
      add(op.skillRef, 'skill', false, 'skillRef');
      add(op.treeRef, 'tree', false, 'treeRef');
      for (const found of criteriaRefs(op.criteria)) {
        // A rule that points at something that is not applied cannot work: required.
        add(found.value, found.kind, true, `criteria.${found.key}`);
      }
      break;
    case 'update_goal':
      add(op.goalId, 'goal', true, 'goalId');
      break;
    default:
      break;
  }
  return uses;
}

/**
 * The operation with some optional refs removed (the targets were not applied, so the link is
 * dropped but the item is still created). `fields` are the `field` names of `operationRefs`.
 */
export function withoutRefs(op: ProposalOperation, fields: readonly string[]): ProposalOperation {
  if (fields.length === 0) return op;
  const topLevel = new Set(
    fields.filter((field) => !field.startsWith('patch.') && !field.startsWith('skillRefs[')),
  );
  const patchKeys = new Set(
    fields
      .filter((field) => field.startsWith('patch.'))
      .map((field) => field.slice('patch.'.length)),
  );
  const droppedSkills = new Set(fields.filter((field) => field.startsWith('skillRefs[')));
  let copy: Record<string, unknown> = omitKeys({ ...op }, topLevel);
  if (op.op === 'update_task' && patchKeys.size > 0) {
    copy = { ...copy, patch: omitKeys({ ...op.patch }, patchKeys) };
  }
  if (op.op === 'create_task' && op.skillRefs && droppedSkills.size > 0) {
    copy = {
      ...copy,
      skillRefs: op.skillRefs.filter(
        (_, index) => !droppedSkills.has(`skillRefs[${String(index)}].ref`),
      ),
    };
  }
  return copy as unknown as ProposalOperation;
}

/** A copy of `record` without the given keys. */
export function omitKeys(
  record: Record<string, unknown>,
  keys: ReadonlySet<string>,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));
}

/** The temp ids (`$…`) an operation uses. */
function tempRefs(op: ProposalOperation): RefUse[] {
  return operationRefs(op).filter((use) => isTempId(use.ref));
}

/**
 * Indexes of the operations that (transitively) need the temp id defined by `ops[index]` —
 * the ones that lose a reference when that operation is left out.
 */
export function dependentsOf(ops: readonly ProposalOperation[], index: number): number[] {
  const root = ops[index];
  if (!root) return [];
  const defined = new Set<string>();
  const first = definedRef(root);
  if (first) defined.add(first.id);
  const result: number[] = [];
  for (let i = index + 1; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op) continue;
    if (tempRefs(op).some((use) => defined.has(use.ref))) {
      result.push(i);
      const own = definedRef(op);
      if (own) defined.add(own.id);
    }
  }
  return result;
}

export interface SelectionPlan {
  /** Operations that will run, in proposal order. */
  apply: number[];
  /** Selected operations that cannot run because something they require was not applied. */
  skipped: { index: number; reason: string }[];
  /** Optional refs that were dropped because their target is not applied: `index → fields`. */
  droppedRefs: Map<number, string[]>;
}

/**
 * Decides what runs for a selection. A required temp ref that is not applied skips the operation
 * (a milestone without its goal); an optional one is just dropped (a task without its goal link).
 */
export function planSelection(
  ops: readonly ProposalOperation[],
  selected: ReadonlySet<number>,
): SelectionPlan {
  const applied = new Set<string>();
  const plan: SelectionPlan = { apply: [], skipped: [], droppedRefs: new Map() };
  ops.forEach((op, index) => {
    if (!selected.has(index)) return;
    const dropped: string[] = [];
    let missing: string | null = null;
    for (const use of tempRefs(op)) {
      if (applied.has(use.ref)) continue;
      if (use.required) {
        missing = use.ref;
        break;
      }
      dropped.push(use.field);
    }
    if (missing !== null) {
      plan.skipped.push({ index, reason: `depends on ${missing}, which is not applied` });
      return;
    }
    if (dropped.length > 0) plan.droppedRefs.set(index, dropped);
    plan.apply.push(index);
    const own = definedRef(op);
    if (own) applied.add(own.id);
  });
  return plan;
}

// ---- Summaries ------------------------------------------------------------------------------------------

export type SummaryKey =
  | 'goals'
  | 'milestones'
  | 'tasks'
  | 'habits'
  | 'trees'
  | 'skills'
  | 'edges'
  | 'achievements'
  | 'notes'
  | 'updates'
  | 'memory'
  | 'areas';

export type OperationCounts = Record<SummaryKey, number>;

export function emptyCounts(): OperationCounts {
  return {
    goals: 0,
    milestones: 0,
    tasks: 0,
    habits: 0,
    trees: 0,
    skills: 0,
    edges: 0,
    achievements: 0,
    notes: 0,
    updates: 0,
    memory: 0,
    areas: 0,
  };
}

const COUNT_KEY: Record<OperationKind, SummaryKey> = {
  create_area: 'areas',
  create_goal: 'goals',
  create_milestone: 'milestones',
  create_task: 'tasks',
  update_task: 'updates',
  set_task_status: 'updates',
  create_habit: 'habits',
  create_skill_tree: 'trees',
  create_skill: 'skills',
  create_skill_edge: 'edges',
  create_achievement: 'achievements',
  update_goal: 'updates',
  create_note: 'notes',
  memory_update: 'memory',
};

/** How many things of each kind the (selected) operations touch. */
export function countOperations(
  ops: readonly ProposalOperation[],
  selected?: ReadonlySet<number>,
): OperationCounts {
  const counts = emptyCounts();
  ops.forEach((op, index) => {
    if (selected && !selected.has(index)) return;
    counts[COUNT_KEY[op.op]] += 1;
  });
  return counts;
}

/** The card section an operation belongs to (docs/ai/tools-and-proposals.md "Proposal card UI"). */
export type OperationGroup =
  'goal' | 'milestones' | 'tasks' | 'habits' | 'skills' | 'achievements' | 'notes' | 'memory';

export function operationGroup(op: ProposalOperation): OperationGroup {
  switch (op.op) {
    case 'create_area':
    case 'create_goal':
    case 'update_goal':
      return 'goal';
    case 'create_milestone':
      return 'milestones';
    case 'create_task':
    case 'update_task':
    case 'set_task_status':
      return 'tasks';
    case 'create_habit':
      return 'habits';
    case 'create_skill_tree':
    case 'create_skill':
    case 'create_skill_edge':
      return 'skills';
    case 'create_achievement':
      return 'achievements';
    case 'create_note':
      return 'notes';
    case 'memory_update':
      return 'memory';
  }
}
