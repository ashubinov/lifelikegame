/**
 * Applying, editing, rejecting and reverting proposals (docs/ai/tools-and-proposals.md).
 *
 * Applying re-validates the selected operations against the current data, then writes everything in
 * ONE transaction: a failure in any operation rolls back the lot. Every row it creates carries
 * `source = 'ai'` and the proposal id. Notes are files, so they are written right after the commit
 * and reported per operation.
 *
 * Reverting soft-deletes what the proposal created if it is unchanged since (a signature recorded at
 * apply time says so); things the user changed are listed first and only removed on confirmation.
 */
import { isStuckTransactionError } from '@/db/client';
import type { Repositories, TxRepositories } from '@/db/instance';
import {
  definedRef,
  isTempId,
  mapCriteriaRefs,
  parseOperation,
  planSelection,
  withoutRefs,
  type ProposalOperation,
} from '@/domain/ai/operations';
import {
  isProposalExpired,
  PROPOSAL_EXPIRY_DAYS,
  type AiProposalRecord,
  type ApplyEntityType,
  type ApplyOpResult,
  type ApplyResult,
} from '@/domain/ai/types';
import { emptyWorld, validateOperationsDetailed } from '@/domain/ai/validate';
import { achievementIconNames, skillIconNames } from './iconNames';
import { newAchievementSchema } from '@/domain/achievements/types';
import { goalPatchSchema, hasValidDates, newGoalSchema } from '@/domain/goals/types';
import { normalizeTarget, newHabitSchema } from '@/domain/habits/types';
import { hashText } from '@/domain/notes/hash';
import type { Settings } from '@/domain/settings/schema';
import { computeTiers } from '@/domain/skills/graph';
import {
  DEFAULT_MAX_LEVEL,
  newSkillSchema,
  normalizeLinks,
  withResourceIds,
} from '@/domain/skills/types';
import {
  DEFAULT_SUBTASK_DIFFICULTY,
  DEFAULT_PRIORITY,
  newTaskSchema,
  taskPatchSchema,
} from '@/domain/tasks/types';
import { orderAfter } from '@/domain/tasks/ordering';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { announceRevert, revertSourceXp } from '@/features/gamification/award';
import { logger } from '@/services/logger';
import { buildWorld } from './world';

export type ProposalErrorCode =
  'not_found' | 'bad_status' | 'damaged' | 'nothing_selected' | 'invalid' | 'apply_failed';

export class ProposalError extends Error {
  constructor(
    readonly code: ProposalErrorCode,
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message);
    this.name = 'ProposalError';
  }
}

/** The vault, as the proposal service needs it. */
export interface NoteWriter {
  /** Creates a note at a path relative to the app folder. Returns the final vault path. */
  create(relativePath: string, content: string): Promise<{ path: string; hash: string }>;
  /** `unchanged` when the file still has `hash`, `changed` when edited, `missing` when gone. */
  check(path: string, hash: string): Promise<'unchanged' | 'changed' | 'missing'>;
  trash(path: string): Promise<void>;
}

export interface ProposalServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  notes?: NoteWriter | undefined;
  /** Runs after an apply or revert (the achievement engine re-evaluates). */
  afterChange?: (() => Promise<void>) | undefined;
}

export interface ApplyOutcome {
  proposal: AiProposalRecord;
  applied: number;
  skipped: number;
  failed: number;
}

export interface RevertItem {
  index: number;
  entityType: ApplyEntityType;
  entityId: string;
  /** The title or name from the operation, for the confirmation list. */
  label: string;
}

export interface RevertPreview {
  untouched: RevertItem[];
  /** Changed since the apply: only removed when the user confirms. */
  modified: RevertItem[];
}

const LABEL_FIELDS: Record<string, 'title' | 'name' | 'path'> = {
  create_area: 'name',
  create_goal: 'title',
  create_milestone: 'title',
  create_task: 'title',
  create_habit: 'title',
  create_skill_tree: 'name',
  create_skill: 'name',
  create_achievement: 'title',
  create_note: 'path',
};

function labelOf(op: ProposalOperation | undefined): string {
  if (!op) return '';
  const field = LABEL_FIELDS[op.op];
  if (field) {
    const value = (op as unknown as Record<string, unknown>)[field];
    return typeof value === 'string' ? value : '';
  }
  if (op.op === 'create_skill_edge') return `${op.fromRef} → ${op.toRef}`;
  if (op.op === 'update_task' || op.op === 'set_task_status') return op.taskId;
  if (op.op === 'update_goal') return op.goalId;
  return op.op;
}

const pickIcon = (
  name: string | null | undefined,
  allowed: readonly string[],
  fallback: string,
): string => (name && allowed.includes(name) ? name : fallback);

export function createProposalService(deps: ProposalServiceDeps) {
  const { repos, clock, bus } = deps;
  const settings = (): Settings => deps.getSettings();
  const logicalDay = (iso: string): LogicalDate =>
    getLogicalDate(new Date(iso), settings()['general.day_start_hour'], deps.timeZone);

  async function require(id: string): Promise<AiProposalRecord> {
    const proposal = await repos.ai.getProposal(id);
    if (!proposal) throw new ProposalError('not_found', `Proposal ${id} not found`);
    return proposal;
  }

  // ---- Signatures: "has the user changed this since?" -------------------------------------------

  async function signatureOf(
    r: TxRepositories,
    type: ApplyEntityType,
    id: string,
  ): Promise<string | null> {
    switch (type) {
      case 'goal': {
        const goal = await r.goals.get(id);
        if (goal?.deletedAt !== null) return null;
        return hashText(
          [
            goal.title,
            goal.description,
            goal.why,
            goal.status,
            goal.areaId,
            goal.targetDate,
            goal.startDate,
            goal.priority,
            goal.size,
            goal.progressMode,
            goal.manualProgress,
            goal.metricCurrent,
          ].join('|'),
        );
      }
      case 'milestone': {
        const milestone = await r.goals.getMilestone(id);
        if (milestone?.deletedAt !== null) return null;
        return hashText(
          [milestone.title, milestone.status, milestone.dueDate, milestone.description].join('|'),
        );
      }
      case 'task': {
        const task = await r.tasks.get(id);
        if (task?.deletedAt !== null) return null;
        // Dates are left out on purpose: the nightly roll-over moves them without the user.
        return hashText(
          [
            task.title,
            task.description,
            task.status,
            task.difficulty,
            task.priority,
            task.estimateMinutes,
            task.goalId,
            task.milestoneId,
            task.parentTaskId,
          ].join('|'),
        );
      }
      case 'habit': {
        const habit = await r.habits.get(id);
        if (habit?.deletedAt !== null) return null;
        const logs = await r.habits.listLogs(id);
        return hashText(
          [
            habit.title,
            habit.description,
            habit.kind,
            habit.targetValue,
            JSON.stringify(habit.schedule),
            habit.difficulty,
            habit.archivedAt,
            logs.length,
          ].join('|'),
        );
      }
      case 'tree': {
        const tree = await r.skills.getTree(id);
        if (tree?.deletedAt !== null) return null;
        return hashText([tree.name, tree.description, tree.icon].join('|'));
      }
      case 'skill': {
        const skill = await r.skills.getSkill(id);
        if (skill?.deletedAt !== null) return null;
        const xp = (await r.skills.xpTotals()).get(id) ?? 0;
        return hashText(
          [
            skill.name,
            skill.description,
            skill.masteryCriteria,
            skill.maxLevel,
            JSON.stringify(skill.resources),
            xp,
          ].join('|'),
        );
      }
      case 'edge': {
        const edge = await r.skills.getEdge(id);
        return edge ? String(edge.requiredLevel) : null;
      }
      case 'achievement': {
        const item = await r.achievements.get(id);
        if (item?.deletedAt !== null) return null;
        return hashText(
          [
            item.title,
            item.description,
            item.rarity,
            JSON.stringify(item.criteria),
            item.unlockedAt ?? '',
          ].join('|'),
        );
      }
      case 'area': {
        const area = await r.areas.get(id);
        return area ? hashText([area.name, area.color, area.icon].join('|')) : null;
      }
      case 'note':
      case 'memory':
        return null;
    }
  }

  // ---- Edit / reject / expire -----------------------------------------------------------------------

  /** Replaces one operation with an edited one, after validating the whole proposal again. */
  async function editOperation(id: string, index: number, raw: unknown): Promise<AiProposalRecord> {
    const proposal = await require(id);
    if (proposal.status !== 'pending' && proposal.status !== 'expired') {
      throw new ProposalError('bad_status', 'Only a proposal that was not applied can be edited');
    }
    if (proposal.damaged) throw new ProposalError('damaged', 'The proposal cannot be read');
    const parsed = parseOperation(raw);
    if (!parsed.ok) throw new ProposalError('invalid', parsed.error, [parsed.error]);
    const ops = proposal.operations.map((op, i) => (i === index ? parsed.op : op));
    const world = await buildWorld(repos, logicalDay(proposal.createdAt), ops);
    const problems = validateOperationsDetailed([], ops, world)
      .filter((problem) => problem.index === index || problem.index === -1)
      .map((problem) => problem.message);
    if (problems.length > 0) throw new ProposalError('invalid', problems.join('; '), problems);
    await repos.ai.setProposalOperations(id, ops);
    bus.emit({ type: 'ai.changed' });
    return require(id);
  }

  async function reject(id: string): Promise<void> {
    const proposal = await require(id);
    if (proposal.status !== 'pending' && proposal.status !== 'expired') {
      throw new ProposalError('bad_status', 'Only a pending proposal can be rejected');
    }
    await repos.ai.setProposalStatus(id, 'rejected');
    bus.emit({ type: 'ai.changed' });
  }

  /** Pending proposals older than a week become `expired` (they can still be re-validated and applied). */
  async function expireStale(): Promise<number> {
    const before = new Date(clock.now().getTime() - PROPOSAL_EXPIRY_DAYS * 86_400_000);
    const count = await repos.ai.expirePendingBefore(before);
    if (count > 0) bus.emit({ type: 'ai.changed' });
    return count;
  }

  // ---- Apply ---------------------------------------------------------------------------------------------

  interface TxState {
    r: TxRepositories;
    proposalId: string;
    idMap: Map<string, string>;
    areaByName: Map<string, string>;
    touchedTrees: Set<string>;
    memoryBefore?: string;
    skillLinksChanged: boolean;
  }

  const resolveRef = (state: TxState, ref: string | null | undefined): string | undefined => {
    if (!ref) return undefined;
    if (!isTempId(ref)) return ref;
    const real = state.idMap.get(ref);
    if (!real) throw new Error(`${ref} was not created`);
    return real;
  };

  async function applyOne(
    state: TxState,
    op: ProposalOperation,
    today: LogicalDate,
  ): Promise<{ type: ApplyEntityType; id: string; before?: Record<string, unknown> } | null> {
    const { r, proposalId } = state;
    const config = settings();
    const source = 'ai' as const;
    switch (op.op) {
      case 'create_area': {
        const key = op.name.trim().toLowerCase();
        const existing = state.areaByName.get(key);
        if (existing) {
          if (op.tempId) state.idMap.set(op.tempId, existing);
          return null; // nothing new: the area is already there
        }
        const id = await r.areas.insert({
          name: op.name.trim(),
          sortOrder: orderAfter(await r.areas.maxSortOrder()),
        });
        state.areaByName.set(key, id);
        if (op.tempId) state.idMap.set(op.tempId, id);
        return { type: 'area', id };
      }
      case 'create_goal': {
        const areaId = op.areaName
          ? state.areaByName.get(op.areaName.trim().toLowerCase())
          : undefined;
        const parentGoalId = resolveRef(state, op.parentRef);
        const mode = op.progressMode ?? (op.metric ? 'metric' : 'tasks');
        const parsed = newGoalSchema.parse({
          title: op.title,
          description: op.description ?? null,
          why: op.why ?? null,
          areaId: areaId ?? null,
          parentGoalId: parentGoalId ?? null,
          size: op.size,
          priority: op.priority,
          progressMode: mode,
          metricUnit: op.metric?.unit ?? null,
          metricStart: op.metric?.start ?? null,
          metricTarget: op.metric?.target ?? null,
          startDate: op.startDate ?? null,
          targetDate: op.targetDate ?? null,
          source,
          proposalId,
        });
        if (!hasValidDates(parsed.startDate ?? null, parsed.targetDate ?? null)) {
          throw new Error('The start date is after the target date');
        }
        const id = await r.goals.insert({
          ...parsed,
          metricCurrent: mode === 'metric' ? (op.metric?.start ?? null) : null,
          sortOrder: orderAfter(await r.goals.maxSortOrder()),
        });
        state.idMap.set(op.tempId, id);
        return { type: 'goal', id };
      }
      case 'create_milestone': {
        const goalId = resolveRef(state, op.goalRef);
        if (!goalId) throw new Error('The milestone has no goal');
        const id = await r.goals.insertMilestone({
          goalId,
          title: op.title,
          dueDate: op.dueDate ?? null,
          sortOrder: orderAfter(await r.goals.maxMilestoneSortOrder(goalId)),
        });
        if (op.tempId) state.idMap.set(op.tempId, id);
        return { type: 'milestone', id };
      }
      case 'create_task': {
        let goalId = resolveRef(state, op.goalRef) ?? null;
        let milestoneId = resolveRef(state, op.milestoneRef) ?? null;
        if (milestoneId) {
          const milestone = await r.goals.getMilestone(milestoneId);
          if (milestone?.deletedAt !== null) {
            milestoneId = null;
          } else if (goalId === null) {
            goalId = milestone.goalId;
          } else if (goalId !== milestone.goalId) {
            milestoneId = null; // a milestone of another goal: keep the goal, drop the milestone
          }
        }
        if (goalId === null) milestoneId = null;
        const parentTaskId = resolveRef(state, op.parentRef) ?? null;
        if (parentTaskId) {
          const parent = await r.tasks.get(parentTaskId);
          if (parent?.deletedAt !== null) throw new Error('The parent task does not exist');
          if (parent.parentTaskId !== null) throw new Error('Subtasks cannot have subtasks');
        }
        const parsed = newTaskSchema.parse({
          title: op.title,
          description: op.description ?? null,
          priority: op.priority ?? DEFAULT_PRIORITY,
          difficulty:
            op.difficulty ??
            (parentTaskId ? DEFAULT_SUBTASK_DIFFICULTY : config['tasks.default_difficulty']),
          estimateMinutes: op.estimateMinutes ?? null,
          scheduledDate: op.scheduledDate ?? null,
          scheduledTime: op.scheduledDate ? (op.scheduledTime ?? null) : null,
          dueDate: op.dueDate ?? null,
          goalId,
          milestoneId,
          parentTaskId,
          source,
          proposalId,
        });
        const id = await r.tasks.insert({
          ...parsed,
          sortOrder: orderAfter(await r.tasks.maxSortOrder()),
        });
        const links = normalizeLinks(
          (op.skillRefs ?? []).flatMap((link) => {
            const skillId = resolveRef(state, link.ref);
            return skillId ? [{ skillId, weight: link.weight ?? 1 }] : [];
          }),
        );
        if (links.length > 0) {
          await r.skills.setTaskSkills(id, links);
          state.skillLinksChanged = true;
        }
        if (op.tempId) state.idMap.set(op.tempId, id);
        return { type: 'task', id };
      }
      case 'update_task': {
        const task = await r.tasks.get(op.taskId);
        if (task?.deletedAt !== null) throw new Error(`Task ${op.taskId} no longer exists`);
        if (task.status === 'done' || task.status === 'cancelled') {
          throw new Error(`Task ${op.taskId} is already ${task.status}`);
        }
        const patch = taskPatchSchema.parse({ ...op.patch });
        const columns: Record<string, unknown> = {};
        const before: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
          if (key === 'tags') continue;
          const previous = task[key as keyof typeof task];
          if (value !== previous) {
            columns[key] = value;
            before[key] = previous;
          }
        }
        if ('scheduledDate' in columns) {
          columns.rolloverCount = 0;
          before.rolloverCount = task.rolloverCount;
          if (columns.scheduledDate === null) {
            columns.scheduledTime = null;
            before.scheduledTime = task.scheduledTime;
          }
        }
        // A milestone must stay in the goal the task points at.
        const nextGoal = ('goalId' in columns ? columns.goalId : task.goalId) as string | null;
        if (nextGoal === null && task.milestoneId !== null && !('milestoneId' in columns)) {
          columns.milestoneId = null;
          before.milestoneId = task.milestoneId;
        }
        await r.tasks.update(op.taskId, columns);
        return { type: 'task', id: op.taskId, before };
      }
      case 'set_task_status': {
        const task = await r.tasks.get(op.taskId);
        if (task?.deletedAt !== null) throw new Error(`Task ${op.taskId} no longer exists`);
        if (task.status === 'done' || task.status === 'cancelled') {
          throw new Error(`Task ${op.taskId} is already ${task.status}`);
        }
        await r.tasks.update(op.taskId, { status: 'cancelled' });
        return { type: 'task', id: op.taskId, before: { status: task.status } };
      }
      case 'create_habit': {
        const kind = op.kind ?? 'boolean';
        const parsed = newHabitSchema.parse({
          title: op.title,
          description: op.description ?? null,
          kind,
          schedule: op.schedule ?? { type: 'daily' },
          difficulty: op.difficulty ?? config['tasks.default_difficulty'],
          goalId: resolveRef(state, op.goalRef) ?? null,
          skillId: resolveRef(state, op.skillRef) ?? null,
          reminderTime: op.reminderTime ?? null,
          source,
          proposalId,
        });
        const id = await r.habits.insert({
          title: parsed.title,
          description: parsed.description ?? null,
          kind,
          targetValue: normalizeTarget(kind, op.target ?? undefined),
          schedule: parsed.schedule ?? { type: 'daily' },
          difficulty: parsed.difficulty ?? config['tasks.default_difficulty'],
          goalId: parsed.goalId ?? null,
          skillId: parsed.skillId ?? null,
          reminderTime: parsed.reminderTime ?? null,
          source,
          proposalId,
          startDate: today,
          sortOrder: orderAfter(await r.habits.maxSortOrder()),
        });
        if (op.tempId) state.idMap.set(op.tempId, id);
        return { type: 'habit', id };
      }
      case 'create_skill_tree': {
        const id = await r.skills.insertTree({
          name: op.name,
          description: op.description ?? null,
          icon: pickIcon(op.icon, skillIconNames, 'network'),
          goalId: resolveRef(state, op.goalRef) ?? null,
          source,
          proposalId,
          sortOrder: orderAfter(await r.skills.maxTreeSortOrder()),
        });
        state.idMap.set(op.tempId, id);
        return { type: 'tree', id };
      }
      case 'create_skill': {
        const treeId = resolveRef(state, op.treeRef);
        if (!treeId) throw new Error('The skill has no tree');
        const valid = newSkillSchema.parse({
          name: op.name,
          description: op.description ?? null,
          masteryCriteria: op.masteryCriteria ?? null,
          maxLevel: op.maxLevel ?? DEFAULT_MAX_LEVEL,
          icon: pickIcon(op.icon, skillIconNames, 'layers'),
          resources: (op.resources ?? []).map((resource) => ({
            title: resource.title,
            ...(resource.url ? { url: resource.url } : {}),
            kind: resource.kind ?? 'other',
            done: false,
          })),
          source,
          proposalId,
        });
        const id = await r.skills.insertSkill({
          ...valid,
          treeId,
          resources: withResourceIds(valid.resources ?? [], () => newId()),
        });
        state.idMap.set(op.tempId, id);
        state.touchedTrees.add(treeId);
        return { type: 'skill', id };
      }
      case 'create_skill_edge': {
        const from = resolveRef(state, op.fromRef);
        const to = resolveRef(state, op.toRef);
        if (!from || !to) throw new Error('The prerequisite points at a missing skill');
        const source = await r.skills.getSkill(from);
        const id = await r.skills.insertEdge(
          from,
          to,
          Math.min(Math.max(1, op.requiredLevel ?? 1), source?.maxLevel ?? DEFAULT_MAX_LEVEL),
        );
        if (source) state.touchedTrees.add(source.treeId);
        return { type: 'edge', id };
      }
      case 'create_achievement': {
        const criteria = mapCriteriaRefs(
          op.criteria as Parameters<typeof mapCriteriaRefs>[0],
          (value) => (isTempId(value) ? (state.idMap.get(value) ?? value) : value),
        );
        const rarity = op.rarity;
        const fields = newAchievementSchema.parse({
          title: op.title,
          description: op.description,
          icon: pickIcon(op.icon, achievementIconNames, 'trophy'),
          rarity,
          category: op.category ?? 'custom',
          hidden: op.hidden ?? false,
          xpReward: op.xpReward ?? config['xp.achievement_by_rarity'][rarity],
          goalId: resolveRef(state, op.goalRef) ?? null,
          skillId: resolveRef(state, op.skillRef) ?? null,
          treeId: resolveRef(state, op.treeRef) ?? null,
        });
        const id = await r.achievements.insert({
          key: null,
          title: fields.title,
          description: fields.description,
          icon: fields.icon,
          rarity: fields.rarity,
          category: fields.category,
          criteria,
          hidden: fields.hidden,
          xpReward: fields.xpReward,
          rewardCosmeticId: null,
          goalId: fields.goalId,
          skillId: fields.skillId,
          treeId: fields.treeId,
          source,
          proposalId,
        });
        if (op.tempId) state.idMap.set(op.tempId, id);
        return { type: 'achievement', id };
      }
      case 'update_goal': {
        const goal = await r.goals.get(op.goalId);
        if (goal?.deletedAt !== null) throw new Error(`Goal ${op.goalId} no longer exists`);
        const patch = goalPatchSchema.parse({ ...op.patch });
        const columns: Record<string, unknown> = {};
        const before: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
          const previous = goal[key as keyof typeof goal];
          if (value !== previous) {
            columns[key] = value;
            before[key] = previous;
          }
        }
        const start = ('startDate' in columns ? columns.startDate : goal.startDate) as
          string | null;
        const target = ('targetDate' in columns ? columns.targetDate : goal.targetDate) as
          string | null;
        if (!hasValidDates(start, target))
          throw new Error('The start date is after the target date');
        await r.goals.update(op.goalId, columns);
        return { type: 'goal', id: op.goalId, before };
      }
      case 'memory_update': {
        const current = await r.ai.getMemory();
        state.memoryBefore = current;
        await r.ai.setMemory(applyMemoryChange(current, op.add ?? [], op.remove ?? []));
        return { type: 'memory', id: 'me' };
      }
      case 'create_note':
        return null; // written after the commit
    }
  }

  /**
   * Applies the selected operations. `selected` defaults to all of them; indexes refer to the
   * proposal's operation list.
   */
  async function apply(id: string, selected?: readonly number[]): Promise<ApplyOutcome> {
    const proposal = await require(id);
    if (proposal.status !== 'pending' && proposal.status !== 'expired') {
      throw new ProposalError('bad_status', 'This proposal was already handled');
    }
    if (proposal.damaged) throw new ProposalError('damaged', 'The proposal cannot be read');
    const ops = proposal.operations;
    const selectedSet = new Set(selected ?? ops.map((_, index) => index));
    const plan = planSelection(ops, selectedSet);

    const results: ApplyOpResult[] = ops.map((_, index) => ({
      index,
      status: 'skipped',
      error: selectedSet.has(index) ? undefined : 'not selected',
    }));
    for (const { index, reason } of plan.skipped)
      results[index] = { index, status: 'skipped', error: reason };

    // Validate again against the data as it is now. "Past" is relative to the day it was proposed.
    const today = logicalDay(clock.now().toISOString());
    const effective = new Map<number, ProposalOperation>(
      plan.apply.flatMap((index) => {
        const op = ops[index];
        return op ? [[index, withoutRefs(op, plan.droppedRefs.get(index) ?? [])] as const] : [];
      }),
    );
    const world = await buildWorld(repos, logicalDay(proposal.createdAt), [...effective.values()]);
    const accepted: ProposalOperation[] = [];
    const toRun: { index: number; op: ProposalOperation }[] = [];
    for (const index of plan.apply) {
      const op = effective.get(index);
      if (!op) continue;
      const problems = validateOperationsDetailed(accepted, [op], world);
      if (problems.length > 0) {
        results[index] = {
          index,
          status: 'skipped',
          error: problems
            .map((problem) => problem.message.replace(/^operation 1 \([a-z_]+\): /, ''))
            .join('; '),
        };
        continue;
      }
      accepted.push(op);
      toRun.push({ index, op });
    }
    if (toRun.length === 0) {
      throw new ProposalError(
        'nothing_selected',
        'Nothing can be applied',
        results.flatMap((result) => (result.error ? [result.error] : [])),
      );
    }

    // ---- One transaction for everything except note files ---------------------------------------------
    const idMapOut: Record<string, string> = {};
    let memoryBefore: string | undefined;
    const events: (() => void)[] = [];
    let status: 'applied' | 'partially_applied' = 'applied';

    const work = async (r: TxRepositories): Promise<void> => {
      // A retry starts from nothing: events of a failed first run must not be sent twice.
      events.length = 0;
      const areas = await r.areas.list();
      const state: TxState = {
        r,
        proposalId: proposal.id,
        idMap: new Map(),
        areaByName: new Map(
          areas.map((area) => [area.name.trim().toLowerCase(), area.id] as const),
        ),
        touchedTrees: new Set(),
        skillLinksChanged: false,
      };
      for (const { index, op } of toRun) {
        let created: Awaited<ReturnType<typeof applyOne>>;
        try {
          created = await applyOne(state, op, today);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'unknown error';
          throw new ProposalError('apply_failed', `Operation ${String(index + 1)}: ${message}`);
        }
        results[index] =
          created === null
            ? { index, status: 'applied' }
            : {
                index,
                status: 'applied',
                entityType: created.type,
                entityId: created.id,
                ...(created.before ? { before: created.before } : {}),
              };
      }

      // Keep each tree's layout tiers in step with its prerequisite edges.
      for (const treeId of state.touchedTrees) {
        const skills = await r.skills.listSkills(treeId);
        const edges = await r.skills.listEdges(treeId);
        const tiers = computeTiers(
          skills.map((skill) => skill.id),
          edges,
        );
        for (const skill of skills) {
          const tier = tiers.get(skill.id) ?? 0;
          if (tier !== skill.tier) await r.skills.updateSkill(skill.id, { tier });
        }
      }

      // The signature of everything created, after all the writes above.
      for (const result of results) {
        if (result.status !== 'applied' || !result.entityType || !result.entityId) continue;
        const stamp = await signatureOf(r, result.entityType, result.entityId);
        if (stamp) result.stamp = stamp;
      }

      memoryBefore = state.memoryBefore;
      for (const [temp, real] of state.idMap) idMapOut[temp] = real;
      if (state.skillLinksChanged)
        events.push(() => {
          bus.emit({ type: 'skill.links_changed' });
        });
      status = results.every((result) => result.status === 'applied')
        ? 'applied'
        : 'partially_applied';
      await r.ai.setProposalStatus(proposal.id, status, {
        applyResult: buildResult(idMapOut, results, memoryBefore),
        appliedAt: clock.now().toISOString(),
      });
    };

    try {
      try {
        await repos.inTx(work);
      } catch (error) {
        if (!isStuckTransactionError(error)) throw error;
        // The database was locked mid-way (another process held the file, or a transaction was
        // left over by a reloaded page). The app runs on one connection, so the ROLLBACK really
        // undid everything and one more try starts clean.
        logger.warn('proposal apply hit a database lock, trying once more', {
          detail: error instanceof Error ? error.message : String(error),
        });
        await repos.inTx(work);
      }
    } catch (error) {
      if (error instanceof ProposalError) throw error;
      throw new ProposalError(
        'apply_failed',
        error instanceof Error ? error.message : 'Applying failed; nothing was changed',
      );
    }

    // ---- Notes: files, written after the commit ------------------------------------------------------
    for (const { index, op } of toRun) {
      if (op.op !== 'create_note') continue;
      if (!deps.notes) {
        results[index] = { index, status: 'failed', error: 'The notes vault is not available' };
        continue;
      }
      try {
        const written = await deps.notes.create(op.path, op.content);
        results[index] = {
          index,
          status: 'applied',
          entityType: 'note',
          entityId: written.path,
          stamp: written.hash,
        };
      } catch (error) {
        results[index] = {
          index,
          status: 'failed',
          error: error instanceof Error ? error.message : 'Could not write the note',
        };
      }
    }
    const finalStatus = results.every((result) => result.status === 'applied')
      ? 'applied'
      : 'partially_applied';
    if (toRun.some(({ op }) => op.op === 'create_note') || finalStatus !== status) {
      await repos.ai.setProposalStatus(proposal.id, finalStatus, {
        applyResult: buildResult(idMapOut, results, memoryBefore),
      });
    }

    // ---- Announce ------------------------------------------------------------------------------------
    let createdCount = 0;
    for (const result of results) {
      if (result.status !== 'applied' || !result.entityType || !result.entityId) continue;
      const op = ops[result.index];
      const isCreate = op?.op.startsWith('create_') ?? false;
      if (isCreate) createdCount += 1;
      switch (result.entityType) {
        case 'area':
          bus.emit({ type: 'areas.changed' });
          break;
        case 'goal':
          bus.emit(
            isCreate
              ? { type: 'goal.created', goalId: result.entityId }
              : { type: 'goal.updated', goalId: result.entityId },
          );
          break;
        case 'milestone': {
          const milestone = await repos.goals.getMilestone(result.entityId);
          if (milestone)
            bus.emit({
              type: 'milestone.created',
              goalId: milestone.goalId,
              milestoneId: milestone.id,
            });
          break;
        }
        case 'task':
          bus.emit(
            isCreate
              ? { type: 'task.created', taskId: result.entityId, parentTaskId: null }
              : { type: 'task.updated', taskId: result.entityId },
          );
          break;
        case 'habit':
          bus.emit({ type: 'habit.created', habitId: result.entityId });
          break;
        case 'tree':
        case 'skill':
        case 'edge':
          bus.emit({ type: 'skills.changed', treeId: null });
          break;
        case 'achievement':
          bus.emit({ type: 'achievements.changed' });
          break;
        default:
          break;
      }
    }
    for (const emit of events) emit();
    const updated = await require(proposal.id);
    bus.emit({ type: 'ai.proposal_applied', proposalId: proposal.id, created: createdCount });
    await deps.afterChange?.();

    return {
      proposal: updated,
      applied: results.filter((result) => result.status === 'applied').length,
      skipped: results.filter((result) => result.status === 'skipped').length,
      failed: results.filter((result) => result.status === 'failed').length,
    };
  }

  // ---- Revert --------------------------------------------------------------------------------------------

  async function classify(proposal: AiProposalRecord): Promise<{
    items: (RevertItem & { state: 'untouched' | 'modified' | 'gone'; result: ApplyOpResult })[];
  }> {
    const result = proposal.applyResult;
    const items: (RevertItem & {
      state: 'untouched' | 'modified' | 'gone';
      result: ApplyOpResult;
    })[] = [];
    if (!result) return { items };
    for (const op of result.ops) {
      if (op.status !== 'applied' || !op.entityType || !op.entityId) continue;
      if (op.entityType === 'memory') continue;
      const base = {
        index: op.index,
        entityType: op.entityType,
        entityId: op.entityId,
        label: labelOf(proposal.operations[op.index]),
        result: op,
      };
      if (op.entityType === 'note') {
        const check =
          deps.notes && op.stamp ? await deps.notes.check(op.entityId, op.stamp) : 'missing';
        items.push({
          ...base,
          state: check === 'unchanged' ? 'untouched' : check === 'changed' ? 'modified' : 'gone',
        });
        continue;
      }
      const current = await signatureOf(repos, op.entityType, op.entityId);
      if (current === null) items.push({ ...base, state: 'gone' });
      else
        items.push({
          ...base,
          state: op.stamp !== undefined && current !== op.stamp ? 'modified' : 'untouched',
        });
    }
    return { items };
  }

  async function previewRevert(id: string): Promise<RevertPreview> {
    const proposal = await require(id);
    const { items } = await classify(proposal);
    const strip = ({
      state: _state,
      result: _result,
      ...item
    }: (typeof items)[number]): RevertItem => item;
    return {
      untouched: items.filter((item) => item.state === 'untouched').map(strip),
      modified: items.filter((item) => item.state === 'modified').map(strip),
    };
  }

  /**
   * Takes the proposal back. Unchanged things are removed; changed ones only when
   * `includeModified` is set. Updates are put back to what they were.
   */
  async function revert(id: string, options: { includeModified?: boolean } = {}): Promise<void> {
    const proposal = await require(id);
    if (proposal.status !== 'applied' && proposal.status !== 'partially_applied') {
      throw new ProposalError('bad_status', 'Only an applied proposal can be reverted');
    }
    const { items } = await classify(proposal);
    const chosen = items.filter(
      (item) =>
        item.state === 'untouched' ||
        (item.state === 'modified' && options.includeModified === true),
    );
    // Dependents first: tasks before milestones before goals, edges before skills before trees.
    const rank: Record<ApplyEntityType, number> = {
      task: 0,
      habit: 0,
      achievement: 0,
      edge: 1,
      milestone: 2,
      skill: 3,
      goal: 4,
      tree: 5,
      area: 6,
      note: 7,
      memory: 8,
    };
    chosen.sort((a, b) => rank[a.entityType] - rank[b.entityType] || b.index - a.index);

    const revertedXp: { amount: number; sourceId: string; totalXp: number }[] = [];
    const events: (() => void)[] = [];
    await repos.inTx(async (r) => {
      for (const item of chosen) {
        const original = proposal.operations[item.index];
        const isCreate = original?.op.startsWith('create_') ?? false;
        switch (item.entityType) {
          case 'task': {
            if (!isCreate) {
              const before = item.result.before ?? {};
              await r.tasks.update(item.entityId, before);
              events.push(() => {
                bus.emit({ type: 'task.updated', taskId: item.entityId });
              });
            } else {
              const task = await r.tasks.get(item.entityId);
              if (task?.status === 'done') {
                const outcome = await revertSourceXp(r, 'task', item.entityId);
                if (outcome.xpReverted > 0) {
                  revertedXp.push({
                    amount: outcome.xpReverted,
                    sourceId: item.entityId,
                    totalXp: outcome.totalXp,
                  });
                }
              }
              await r.tasks.softDelete(item.entityId);
              events.push(() => {
                bus.emit({ type: 'task.deleted', taskId: item.entityId });
              });
            }
            break;
          }
          case 'goal': {
            if (!isCreate) {
              await r.goals.update(item.entityId, item.result.before ?? {});
              events.push(() => {
                bus.emit({ type: 'goal.updated', goalId: item.entityId });
              });
            } else {
              const goal = await r.goals.get(item.entityId);
              if (goal?.deletedAt === null) {
                for (const child of await r.goals.listChildren(item.entityId)) {
                  await r.goals.update(child.id, { parentGoalId: goal.parentGoalId });
                }
                const links = await r.goals.linkedTasks(item.entityId);
                await r.goals.setTaskLinks(
                  links.map((link) => ({ id: link.id, goalId: null, milestoneId: null })),
                );
                await r.goals.softDelete(item.entityId);
              }
              events.push(() => {
                bus.emit({ type: 'goal.deleted', goalId: item.entityId });
              });
            }
            break;
          }
          case 'milestone': {
            const milestone = await r.goals.getMilestone(item.entityId);
            if (milestone?.deletedAt === null) {
              const links = await r.goals.milestoneTasks(item.entityId);
              await r.goals.setTaskLinks(
                links.map((link) => ({ id: link.id, goalId: link.goalId, milestoneId: null })),
              );
              await r.goals.softDeleteMilestone(item.entityId);
              events.push(() => {
                bus.emit({
                  type: 'milestone.deleted',
                  goalId: milestone.goalId,
                  milestoneId: milestone.id,
                });
              });
            }
            break;
          }
          case 'habit':
            await r.habits.softDelete(item.entityId);
            events.push(() => {
              bus.emit({ type: 'habit.deleted', habitId: item.entityId });
            });
            break;
          case 'tree':
            await r.skills.softDeleteTree(item.entityId);
            events.push(() => {
              bus.emit({ type: 'skills.changed', treeId: null });
            });
            break;
          case 'skill':
            await r.skills.softDeleteSkill(item.entityId);
            events.push(() => {
              bus.emit({ type: 'skills.changed', treeId: null });
            });
            break;
          case 'edge':
            await r.skills.deleteEdge(item.entityId);
            events.push(() => {
              bus.emit({ type: 'skills.changed', treeId: null });
            });
            break;
          case 'achievement':
            await r.achievements.softDelete(item.entityId);
            events.push(() => {
              bus.emit({ type: 'achievements.changed' });
            });
            break;
          case 'area': {
            // Only an area no live goal uses any more goes away with the proposal.
            const inUse = (await r.goals.listLive()).some((goal) => goal.areaId === item.entityId);
            if (!inUse) {
              await r.areas.setGoalsArea(await r.areas.goalIds(item.entityId), null);
              await r.areas.delete(item.entityId);
            }
            events.push(() => {
              bus.emit({ type: 'areas.changed' });
            });
            break;
          }
          default:
            break;
        }
      }

      // Memory: undo exactly what this proposal added or removed.
      const memoryOp = proposal.applyResult?.ops.find(
        (op) => op.entityType === 'memory' && op.status === 'applied',
      );
      if (memoryOp && proposal.applyResult?.memoryBefore !== undefined) {
        const op = proposal.operations[memoryOp.index];
        if (op?.op === 'memory_update') {
          const current = await r.ai.getMemory();
          await r.ai.setMemory(applyMemoryChange(current, op.remove ?? [], op.add ?? []));
        }
      }
      await r.ai.setProposalStatus(proposal.id, 'reverted', {
        revertedAt: clock.now().toISOString(),
      });
    });

    // Notes are files: trash them after the database is settled.
    for (const item of chosen) {
      if (item.entityType !== 'note' || !deps.notes) continue;
      try {
        await deps.notes.trash(item.entityId);
      } catch {
        // a note that cannot be trashed stays; the proposal is reverted regardless
      }
    }
    for (const emit of events) emit();
    for (const entry of revertedXp) {
      announceRevert(bus, { xpReverted: entry.amount, totalXp: entry.totalXp }, entry.sourceId);
    }
    bus.emit({ type: 'ai.proposal_reverted', proposalId: proposal.id });
    await deps.afterChange?.();
  }

  return {
    get: require,
    editOperation,
    reject,
    expireStale,
    apply,
    previewRevert,
    revert,
    isExpired: (p: AiProposalRecord) => isProposalExpired(p, clock.now()),
  };
}

export type ProposalService = ReturnType<typeof createProposalService>;

function buildResult(
  idMap: Record<string, string>,
  ops: readonly ApplyOpResult[],
  memoryBefore: string | undefined,
): ApplyResult {
  return {
    idMap,
    ops: ops.map((op) => ({ ...op })),
    ...(memoryBefore !== undefined ? { memoryBefore } : {}),
  };
}

/** One fact per line: removes lines equal to an entry of `remove`, then appends `add` once each. */
export function applyMemoryChange(
  content: string,
  add: readonly string[],
  remove: readonly string[],
): string {
  const clean = (line: string): string => line.trim().replace(/^[-*•]\s*/, '');
  const drop = new Set(remove.map((line) => clean(line).toLowerCase()));
  const lines = content
    .split(/\r?\n/)
    .map(clean)
    .filter((line) => line !== '' && !drop.has(line.toLowerCase()));
  const have = new Set(lines.map((line) => line.toLowerCase()));
  for (const fact of add) {
    const text = clean(fact);
    if (text !== '' && !have.has(text.toLowerCase())) {
      lines.push(text);
      have.add(text.toLowerCase());
    }
  }
  return lines.join('\n');
}

/** Temp ids a proposal defines, for tests and the card. */
export function definedTempIds(ops: readonly ProposalOperation[]): string[] {
  return ops.flatMap((op) => {
    const own = definedRef(op);
    return own ? [own.id] : [];
  });
}

export { emptyWorld };
