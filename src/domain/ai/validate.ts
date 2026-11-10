/**
 * Checks a batch of proposed operations against the rest of the proposal and the current state of
 * the user's data (docs/ai/tools-and-proposals.md): refs resolve, the skill graph stays acyclic,
 * the achievement DSL is valid, dates are not in the past, a note path is safe.
 *
 * Returns precise, English, model-readable problems ("milestoneRef $m9 is not defined") so the
 * agent can fix them in the same turn. An empty list means the batch is fine.
 */
import { criteriaProblems, criteriaSchema } from '../achievements/dsl';
import { hasValidDates } from '../goals/types';
import { wouldCreateCycle } from '../skills/graph';
import type { LogicalDate } from '../time';
import {
  MAX_OPERATIONS,
  definedRef,
  isTempId,
  operationRefs,
  type ProposalOperation,
  type RefKind,
} from './operations';

/** The part of the user's data a proposal can point at. */
export interface ProposalWorld {
  today: LogicalDate;
  goals: ReadonlySet<string>;
  /** milestone id → goal id */
  milestones: ReadonlyMap<string, string>;
  /** task id → status */
  tasks: ReadonlyMap<string, string>;
  habits: ReadonlySet<string>;
  trees: ReadonlySet<string>;
  /** skill id → tree id */
  skills: ReadonlyMap<string, string>;
  skillEdges: readonly { fromSkillId: string; toSkillId: string }[];
  /** Lower-cased names of the existing life areas. */
  areaNames: ReadonlySet<string>;
}

export function emptyWorld(today: LogicalDate): ProposalWorld {
  return {
    today,
    goals: new Set(),
    milestones: new Map(),
    tasks: new Map(),
    habits: new Set(),
    trees: new Set(),
    skills: new Map(),
    skillEdges: [],
    areaNames: new Set(),
  };
}

const KIND_LABEL: Record<RefKind, string> = {
  goal: 'goal',
  milestone: 'milestone',
  task: 'task',
  habit: 'habit',
  tree: 'skill tree',
  skill: 'skill',
  area: 'area',
};

/** A relative `.md` path with no way out of the notes folder. */
export function isSafeNotePath(path: string): boolean {
  if (!path.toLowerCase().endsWith('.md')) return false;
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) return false;
  if (/[<>:"|?*]/.test(path)) return false;
  for (let i = 0; i < path.length; i += 1) if (path.charCodeAt(i) < 32) return false;
  const parts = path.split(/[\\/]/);
  return parts.every(
    (part) => part !== '' && part !== '.' && part !== '..' && !part.startsWith('.'),
  );
}

interface Temp {
  kind: RefKind;
  /** For milestones and skills: the goal / tree they belong to (a ref string). */
  parent?: string | undefined;
}

/**
 * Validates `incoming` as a continuation of `prior` (the operations already in the draft).
 * Temp ids must be defined before they are used, in proposal order.
 */
export function validateOperations(
  prior: readonly ProposalOperation[],
  incoming: readonly ProposalOperation[],
  world: ProposalWorld,
): string[] {
  return validateOperationsDetailed(prior, incoming, world).map((problem) => problem.message);
}

export interface OperationProblem {
  /** Index within `incoming`, or -1 for a problem of the batch as a whole. */
  index: number;
  message: string;
}

/** Like `validateOperations`, but says which operation each problem belongs to. */
export function validateOperationsDetailed(
  prior: readonly ProposalOperation[],
  incoming: readonly ProposalOperation[],
  world: ProposalWorld,
): OperationProblem[] {
  const problems: OperationProblem[] = [];
  const temps = new Map<string, Temp>();

  const register = (op: ProposalOperation): void => {
    const own = definedRef(op);
    if (!own) return;
    const parent =
      op.op === 'create_milestone' ? op.goalRef : op.op === 'create_skill' ? op.treeRef : undefined;
    temps.set(own.id, { kind: own.kind, parent });
  };
  for (const op of prior) register(op);

  if (prior.length + incoming.length > MAX_OPERATIONS) {
    problems.push({
      index: -1,
      message: `a proposal holds at most ${String(MAX_OPERATIONS)} operations; split the plan and propose the rest later`,
    });
  }

  const edges = [...world.skillEdges];
  for (const op of prior) {
    if (op.op === 'create_skill_edge') edges.push({ fromSkillId: op.fromRef, toSkillId: op.toRef });
  }

  incoming.forEach((op, i) => {
    const label = `operation ${String(i + 1)} (${op.op})`;
    const fail = (message: string): void => {
      problems.push({ index: i, message: `${label}: ${message}` });
    };

    // Temp ids: unique.
    const own = definedRef(op);
    if (own && temps.has(own.id)) fail(`temp id ${own.id} is already used`);

    // Refs: resolve and have the right kind.
    for (const use of operationRefs(op)) {
      const where = use.field;
      if (isTempId(use.ref)) {
        const found = temps.get(use.ref);
        if (!found) {
          fail(`${where} ${use.ref} is not defined (define it earlier in the proposal)`);
        } else if (found.kind !== use.kind) {
          fail(
            `${where} ${use.ref} is a ${KIND_LABEL[found.kind]}, but a ${KIND_LABEL[use.kind]} is expected`,
          );
        }
        continue;
      }
      const exists = ((): boolean => {
        switch (use.kind) {
          case 'goal':
            return world.goals.has(use.ref);
          case 'milestone':
            return world.milestones.has(use.ref);
          case 'task':
            return world.tasks.has(use.ref);
          case 'habit':
            return world.habits.has(use.ref);
          case 'tree':
            return world.trees.has(use.ref);
          case 'skill':
            return world.skills.has(use.ref);
          case 'area':
            return true;
        }
      })();
      if (!exists)
        fail(`${where} "${use.ref}" is not the id of an existing ${KIND_LABEL[use.kind]}`);
    }

    switch (op.op) {
      case 'create_goal': {
        if (!hasValidDates(op.startDate ?? null, op.targetDate ?? null)) {
          fail('startDate is after targetDate');
        }
        for (const [field, value] of [
          ['startDate', op.startDate],
          ['targetDate', op.targetDate],
        ] as const) {
          if (value && value < world.today) fail(`${field} ${value} is in the past`);
        }
        if (op.progressMode === 'metric' && !op.metric) {
          fail('progressMode "metric" needs a metric {unit, start, target}');
        }
        if (op.metric && op.metric.start === op.metric.target) {
          fail('metric start and target must differ');
        }
        break;
      }
      case 'create_milestone':
        if (op.dueDate && op.dueDate < world.today) fail(`dueDate ${op.dueDate} is in the past`);
        break;
      case 'create_task': {
        for (const [field, value] of [
          ['scheduledDate', op.scheduledDate],
          ['dueDate', op.dueDate],
        ] as const) {
          if (value && value < world.today) fail(`${field} ${value} is in the past`);
        }
        if (op.scheduledTime && !op.scheduledDate) fail('scheduledTime needs a scheduledDate');
        // A milestone must belong to the goal the task points at.
        if (op.milestoneRef && op.goalRef) {
          const milestoneGoal = isTempId(op.milestoneRef)
            ? temps.get(op.milestoneRef)?.parent
            : world.milestones.get(op.milestoneRef);
          if (milestoneGoal !== undefined && milestoneGoal !== op.goalRef) {
            fail(
              `milestoneRef ${op.milestoneRef} belongs to another goal than goalRef ${op.goalRef}`,
            );
          }
        }
        break;
      }
      case 'update_task': {
        const status = world.tasks.get(op.taskId);
        if (status === 'done' || status === 'cancelled') {
          fail(`task ${op.taskId} is already ${status}; finished tasks are not changed`);
        }
        if (op.patch.scheduledDate && op.patch.scheduledDate < world.today) {
          fail(`scheduledDate ${op.patch.scheduledDate} is in the past`);
        }
        if (Object.keys(op.patch).length === 0) fail('the patch changes nothing');
        break;
      }
      case 'set_task_status': {
        const status = world.tasks.get(op.taskId);
        if (status === 'done' || status === 'cancelled') {
          fail(`task ${op.taskId} is already ${status}`);
        }
        break;
      }
      case 'create_habit':
        if (op.kind && op.kind !== 'boolean' && op.target == null) {
          fail(`a ${op.kind} habit needs a target`);
        }
        break;
      case 'create_skill': {
        // Resolved above: treeRef exists. Names within one tree should be distinct.
        break;
      }
      case 'create_skill_edge': {
        const treeOf = (ref: string): string | undefined =>
          isTempId(ref) ? temps.get(ref)?.parent : world.skills.get(ref);
        const fromTree = treeOf(op.fromRef);
        const toTree = treeOf(op.toRef);
        if (fromTree !== undefined && toTree !== undefined && fromTree !== toTree) {
          fail('both skills of a prerequisite must be in the same tree');
        }
        if (op.fromRef === op.toRef) {
          fail('a skill cannot be its own prerequisite');
        } else if (
          edges.some((edge) => edge.fromSkillId === op.fromRef && edge.toSkillId === op.toRef)
        ) {
          fail(`the prerequisite ${op.fromRef} → ${op.toRef} is already there`);
        } else if (wouldCreateCycle(edges, op.fromRef, op.toRef)) {
          fail(`the prerequisite ${op.fromRef} → ${op.toRef} would create a cycle`);
        } else {
          edges.push({ fromSkillId: op.fromRef, toSkillId: op.toRef });
        }
        break;
      }
      case 'create_achievement': {
        const parsed = criteriaSchema.safeParse(op.criteria);
        if (!parsed.success) {
          const detail = parsed.error.issues
            .slice(0, 4)
            .map((issue) => `${issue.path.map(String).join('.') || 'criteria'}: ${issue.message}`)
            .join('; ');
          fail(`criteria is not valid DSL (${detail})`);
        } else if (criteriaProblems(parsed.data).length > 0) {
          fail(`criteria is not valid DSL (${criteriaProblems(parsed.data).join('; ')})`);
        } else if (parsed.data.type === 'manual') {
          fail(
            'criteria "manual" is not allowed for suggested achievements: describe a measurable rule',
          );
        }
        break;
      }
      case 'update_goal': {
        const { patch } = op;
        if (Object.keys(patch).length === 0) fail('the patch changes nothing');
        if (patch.targetDate && patch.targetDate < world.today) {
          fail(`targetDate ${patch.targetDate} is in the past`);
        }
        break;
      }
      case 'create_note':
        if (!isSafeNotePath(op.path)) {
          fail(
            `path "${op.path}" must be a relative .md path like "Notes/Idea.md" without ".." or hidden folders`,
          );
        }
        break;
      case 'memory_update':
        if ((op.add ?? []).length === 0 && (op.remove ?? []).length === 0)
          fail('nothing to add or remove');
        break;
      case 'create_area':
      default:
        break;
    }

    register(op);
  });

  return problems;
}

/** The life areas a batch needs that do not exist yet, in order, without duplicates. */
export function missingAreaNames(
  ops: readonly ProposalOperation[],
  existing: ReadonlySet<string>,
): string[] {
  const seen = new Set(existing);
  const missing: string[] = [];
  for (const op of ops) {
    const name = op.op === 'create_goal' ? op.areaName?.trim() : undefined;
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    missing.push(name);
  }
  return missing;
}
