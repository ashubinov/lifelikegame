/**
 * Skill-tree actions (docs/01-architecture.md §2): load state through repositories, let the pure
 * domain decide, persist everything in ONE transaction, then announce the result on the bus. Every
 * action that makes sense to take back records an undo entry.
 *
 * Built from injected dependencies so tests can drive it with a fake clock and an in-memory
 * database; `actions.ts` binds the real ones.
 */
import type { Repositories, TxRepositories } from '@/db/instance';
import { SkillGraphError } from '@/db/repositories/skillsRepo';
import { computeTiers } from '@/domain/skills/graph';
import { expandTemplate, findTemplate } from '@/domain/skills/templates';
import {
  newSkillSchema,
  newTreeSchema,
  normalizeLinks,
  skillPatchSchema,
  treePatchSchema,
  withResourceIds,
  type NewSkillInput,
  type NewTreeInput,
  type Skill,
  type SkillEdge,
  type SkillLink,
  type SkillLinkInput,
  type SkillPatch,
  type SkillTree,
  type TreePatch,
} from '@/domain/skills/types';
import type { Settings } from '@/domain/settings/schema';
import { computeReorder, orderAfter, type OrderedItem } from '@/domain/tasks/ordering';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import { announceAward, announceRevert, awardProfileXp } from '../gamification/award';
import { announceSkillAward, awardSkillShares } from '../gamification/skillAward';
import { SkillError } from './errors';
import { assertSkillsLinkable } from './links';

export interface SkillServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
}

export interface ActionOptions {
  /** Set to `false` for the redo/undo closures themselves, so they do not record entries. */
  record?: boolean;
}

export interface TemplateNames {
  treeName: string;
  description?: string | null;
  /** The display name for a template skill key. */
  skillName: (key: string) => string;
}

export interface CreateSkillOptions extends ActionOptions {
  /** Makes the new skill depend on this one (the canvas' "add child skill"). */
  prerequisite?: { fromSkillId: string; requiredLevel?: number };
}

export interface ResourceToggle {
  changed: boolean;
  done: boolean;
  /** Profile XP the resource earned (0 when un-ticked or the reward is off). */
  xp: number;
}

type TreeColumns = Parameters<TxRepositories['skills']['updateTree']>[1];
type SkillColumns = Parameters<TxRepositories['skills']['updateSkill']>[1];

interface EdgeLevelChange {
  id: string;
  from: number;
  to: number;
}

export function createSkillService(deps: SkillServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, undo } = deps;

  const todayOf = (): LogicalDate =>
    getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);

  async function requireTree(r: Pick<TxRepositories, 'skills'>, id: string): Promise<SkillTree> {
    const tree = await r.skills.getTree(id);
    if (tree?.deletedAt === null) return tree;
    throw new SkillError('tree_not_found', `Skill tree ${id} not found`);
  }

  async function requireSkill(r: Pick<TxRepositories, 'skills'>, id: string): Promise<Skill> {
    const skill = await r.skills.getSkill(id);
    if (skill?.deletedAt === null) return skill;
    throw new SkillError('not_found', `Skill ${id} not found`);
  }

  async function requireGoal(r: Pick<TxRepositories, 'goals'>, goalId: string): Promise<void> {
    const goal = await r.goals.get(goalId);
    if (goal?.deletedAt !== null)
      throw new SkillError('goal_not_found', `Goal ${goalId} not found`);
  }

  const changed = (treeId: string | null): void => {
    bus.emit({ type: 'skills.changed', treeId });
  };

  /** Keeps `skills.tier` (the layout's depth hint) in step with the prerequisite edges. */
  async function syncTiers(r: Pick<TxRepositories, 'skills'>, treeId: string): Promise<void> {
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

  function clampLevel(level: number, max: number): number {
    return Math.min(Math.max(1, Math.round(level)), Math.max(1, max));
  }

  // ---- Trees ------------------------------------------------------------------------------

  async function createTree(input: NewTreeInput, options: ActionOptions = {}): Promise<SkillTree> {
    const valid = newTreeSchema.parse(input);
    const tree = await repos.inTx(async (r) => {
      if (valid.goalId) await requireGoal(r, valid.goalId);
      const sortOrder = orderAfter(await r.skills.maxTreeSortOrder());
      const id = await r.skills.insertTree({ ...valid, sortOrder });
      return requireTree(r, id);
    });
    changed(tree.id);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_tree_created',
        params: { title: tree.name },
        undo: () => deleteTree(tree.id, { record: false }),
        redo: () => restoreTree(tree.id, { record: false }),
      });
    }
    return tree;
  }

  /** Creates a tree with the skills and prerequisites of a built-in template. */
  async function createTreeFromTemplate(
    templateId: string,
    names: TemplateNames,
    options: ActionOptions = {},
  ): Promise<SkillTree> {
    const template = findTemplate(templateId);
    if (!template) throw new SkillError('not_found', `Template ${templateId} not found`);
    const expanded = expandTemplate(template, names.skillName);
    const tree = await repos.inTx(async (r) => {
      const sortOrder = orderAfter(await r.skills.maxTreeSortOrder());
      const treeId = await r.skills.insertTree({
        name: names.treeName,
        description: names.description ?? null,
        icon: template.icon,
        color: template.color,
        sortOrder,
      });
      const ids: string[] = [];
      for (const skill of expanded.skills) {
        const parsed = newSkillSchema.parse(skill);
        ids.push(await r.skills.insertSkill({ ...parsed, treeId }));
      }
      for (const edge of expanded.edges) {
        const from = ids[edge.from];
        const to = ids[edge.to];
        if (from && to) await r.skills.insertEdge(from, to, edge.level);
      }
      await syncTiers(r, treeId);
      return requireTree(r, treeId);
    });
    changed(tree.id);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_tree_created',
        params: { title: tree.name },
        undo: () => deleteTree(tree.id, { record: false }),
        redo: () => restoreTree(tree.id, { record: false }),
      });
    }
    return tree;
  }

  async function writeTreeColumns(id: string, columns: TreeColumns): Promise<void> {
    await repos.inTx(async (r) => {
      await requireTree(r, id);
      await r.skills.updateTree(id, columns);
    });
    changed(id);
  }

  async function updateTree(
    id: string,
    patch: TreePatch,
    options: ActionOptions = {},
  ): Promise<SkillTree> {
    const valid = treePatchSchema.parse(patch);
    const outcome = await repos.inTx(async (r) => {
      const current = await requireTree(r, id);
      const forward: Record<string, unknown> = {};
      const inverse: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(valid)) {
        const value: unknown = rawValue;
        const previous = current[key as keyof SkillTree];
        if (value !== undefined && value !== previous) {
          forward[key] = value;
          inverse[key] = previous;
        }
      }
      if (typeof forward.goalId === 'string') await requireGoal(r, forward.goalId);
      if (Object.keys(forward).length > 0) await r.skills.updateTree(id, forward);
      return { current, forward, inverse };
    });
    if (Object.keys(outcome.forward).length > 0) {
      changed(id);
      if (options.record !== false) {
        undo.push({
          kind: 'skill_tree_edited',
          params: { title: outcome.current.name },
          undo: () => writeTreeColumns(id, outcome.inverse),
          redo: () => writeTreeColumns(id, outcome.forward),
        });
      }
    }
    return repos.inTx((r) => requireTree(r, id));
  }

  async function deleteTree(id: string, options: ActionOptions = {}): Promise<void> {
    const tree = await repos.inTx(async (r) => {
      const found = await r.skills.getTree(id);
      if (found?.deletedAt !== null) return undefined;
      await r.skills.softDeleteTree(id);
      return found;
    });
    if (!tree) return;
    changed(id);
    bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      undo.push({
        kind: 'skill_tree_deleted',
        params: { title: tree.name },
        undo: () => restoreTree(id, { record: false }),
        redo: () => deleteTree(id, { record: false }),
      });
    }
  }

  async function restoreTree(id: string, options: ActionOptions = {}): Promise<void> {
    const tree = await repos.inTx(async (r) => {
      const found = await r.skills.getTree(id);
      if (found === undefined || found.deletedAt === null) return undefined;
      await r.skills.restoreTree(id);
      return found;
    });
    if (!tree) return;
    changed(id);
    bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      undo.push({
        kind: 'skill_tree_restored',
        params: { title: tree.name },
        undo: () => deleteTree(id, { record: false }),
        redo: () => restoreTree(id, { record: false }),
      });
    }
  }

  async function applyTreeOrders(
    orders: readonly { id: string; sortOrder: number }[],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      for (const order of orders)
        await r.skills.updateTree(order.id, { sortOrder: order.sortOrder });
    });
    changed(null);
  }

  /** Moves a tree to `targetIndex` within the list as displayed. */
  async function reorderTree(
    items: readonly OrderedItem[],
    movedId: string,
    targetIndex: number,
    options: ActionOptions = {},
  ): Promise<void> {
    const updates = computeReorder(items, movedId, targetIndex);
    if (updates.length === 0) return;
    const previous = updates.map((update) => ({
      id: update.id,
      sortOrder: items.find((item) => item.id === update.id)?.sortOrder ?? update.sortOrder,
    }));
    await applyTreeOrders(updates);
    if (options.record !== false) {
      const name = (await repos.inTx((r) => r.skills.getTree(movedId)))?.name ?? '';
      undo.push({
        kind: 'skill_tree_moved',
        params: { title: name },
        undo: () => applyTreeOrders(previous),
        redo: () => applyTreeOrders(updates),
      });
    }
  }

  // ---- Skills -----------------------------------------------------------------------------

  async function createSkill(
    treeId: string,
    input: NewSkillInput,
    options: CreateSkillOptions = {},
  ): Promise<Skill> {
    const valid = newSkillSchema.parse(input);
    const skill = await repos.inTx(async (r) => {
      await requireTree(r, treeId);
      const resources = valid.resources ? withResourceIds(valid.resources, () => newId()) : [];
      const id = await r.skills.insertSkill({ ...valid, treeId, resources });
      if (options.prerequisite) {
        const from = await requireSkill(r, options.prerequisite.fromSkillId);
        if (from.treeId !== treeId) throw new SkillError('cross_tree', 'Another tree');
        await r.skills.insertEdge(
          from.id,
          id,
          clampLevel(options.prerequisite.requiredLevel ?? 1, from.maxLevel),
        );
      }
      await syncTiers(r, treeId);
      return requireSkill(r, id);
    });
    changed(treeId);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_created',
        params: { title: skill.name },
        undo: () => deleteSkill(skill.id, { record: false }),
        redo: () => restoreSkill(skill.id, { record: false }),
      });
    }
    return skill;
  }

  async function writeSkillColumns(
    id: string,
    columns: SkillColumns,
    edgeLevels: readonly { id: string; level: number }[] = [],
  ): Promise<void> {
    const treeId = await repos.inTx(async (r) => {
      const skill = await requireSkill(r, id);
      await r.skills.updateSkill(id, columns);
      for (const edge of edgeLevels) await r.skills.updateEdgeLevel(edge.id, edge.level);
      return skill.treeId;
    });
    changed(treeId);
  }

  async function updateSkill(
    id: string,
    patch: SkillPatch,
    options: ActionOptions = {},
  ): Promise<Skill> {
    const valid = skillPatchSchema.parse(patch);
    const outcome = await repos.inTx(async (r) => {
      const current = await requireSkill(r, id);
      const forward: Record<string, unknown> = {};
      const inverse: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(valid)) {
        const value: unknown = rawValue;
        const previous = current[key as keyof Skill];
        if (value !== undefined && JSON.stringify(value) !== JSON.stringify(previous)) {
          forward[key] = value;
          inverse[key] = previous;
        }
      }
      if (Array.isArray(forward.resources)) {
        forward.resources = withResourceIds(forward.resources as Skill['resources'], () => newId());
      }
      // Lowering the max level must not leave a prerequisite nobody can ever satisfy.
      const edgeChanges: EdgeLevelChange[] = [];
      if (typeof forward.maxLevel === 'number') {
        for (const edge of await r.skills.edgesOfSkill(id)) {
          if (edge.fromSkillId !== id) continue;
          const level = clampLevel(edge.requiredLevel, forward.maxLevel);
          if (level !== edge.requiredLevel) {
            edgeChanges.push({ id: edge.id, from: edge.requiredLevel, to: level });
            await r.skills.updateEdgeLevel(edge.id, level);
          }
        }
      }
      if (Object.keys(forward).length > 0) await r.skills.updateSkill(id, forward);
      return { current, forward, inverse, edgeChanges };
    });
    if (Object.keys(outcome.forward).length > 0) {
      changed(outcome.current.treeId);
      if (options.record !== false) {
        undo.push({
          kind: 'skill_edited',
          params: { title: outcome.current.name },
          undo: () =>
            writeSkillColumns(
              id,
              outcome.inverse,
              outcome.edgeChanges.map((c) => ({ id: c.id, level: c.from })),
            ),
          redo: () =>
            writeSkillColumns(
              id,
              outcome.forward,
              outcome.edgeChanges.map((c) => ({ id: c.id, level: c.to })),
            ),
        });
      }
    }
    return repos.inTx((r) => requireSkill(r, id));
  }

  async function applyPositions(
    positions: readonly { id: string; x: number | null; y: number | null }[],
  ): Promise<string | null> {
    const treeId = await repos.inTx(async (r) => {
      let tree: string | null = null;
      for (const position of positions) {
        const skill = await requireSkill(r, position.id);
        tree = skill.treeId;
        await r.skills.updateSkill(position.id, { posX: position.x, posY: position.y });
      }
      return tree;
    });
    changed(treeId);
    return treeId;
  }

  /** Stores manual positions (a node was dragged). */
  async function moveSkills(
    positions: readonly { id: string; x: number; y: number }[],
    options: ActionOptions = {},
  ): Promise<void> {
    if (positions.length === 0) return;
    const before = await repos.inTx(async (r) => {
      const rows: { id: string; x: number | null; y: number | null; name: string }[] = [];
      for (const position of positions) {
        const skill = await requireSkill(r, position.id);
        rows.push({ id: skill.id, x: skill.posX, y: skill.posY, name: skill.name });
      }
      return rows;
    });
    await applyPositions(positions);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_moved',
        params: { title: before[0]?.name ?? '' },
        undo: async () => {
          await applyPositions(before);
        },
        redo: async () => {
          await applyPositions(positions);
        },
      });
    }
  }

  /** Forgets every manual position of a tree, so the automatic layout applies again. */
  async function resetLayout(treeId: string, options: ActionOptions = {}): Promise<void> {
    const { before, name } = await repos.inTx(async (r) => {
      const tree = await requireTree(r, treeId);
      const skills = await r.skills.listSkills(treeId);
      const moved = skills.filter((skill) => skill.posX !== null || skill.posY !== null);
      await r.skills.clearPositions(treeId);
      return {
        name: tree.name,
        before: moved.map((skill) => ({ id: skill.id, x: skill.posX, y: skill.posY })),
      };
    });
    if (before.length === 0) return;
    changed(treeId);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_layout_reset',
        params: { title: name },
        undo: async () => {
          await applyPositions(before);
        },
        redo: () => resetLayout(treeId, { record: false }),
      });
    }
  }

  async function deleteSkill(id: string, options: ActionOptions = {}): Promise<void> {
    const skill = await repos.inTx(async (r) => {
      const found = await r.skills.getSkill(id);
      if (found?.deletedAt !== null) return undefined;
      await r.skills.softDeleteSkill(id);
      await syncTiers(r, found.treeId);
      return found;
    });
    if (!skill) return;
    changed(skill.treeId);
    bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      undo.push({
        kind: 'skill_deleted',
        params: { title: skill.name },
        undo: () => restoreSkill(id, { record: false }),
        redo: () => deleteSkill(id, { record: false }),
      });
    }
  }

  async function restoreSkill(id: string, options: ActionOptions = {}): Promise<void> {
    const skill = await repos.inTx(async (r) => {
      const found = await r.skills.getSkill(id);
      if (found === undefined || found.deletedAt === null) return undefined;
      await r.skills.restoreSkill(id);
      await syncTiers(r, found.treeId);
      return found;
    });
    if (!skill) return;
    changed(skill.treeId);
    bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      undo.push({
        kind: 'skill_restored',
        params: { title: skill.name },
        undo: () => deleteSkill(id, { record: false }),
        redo: () => restoreSkill(id, { record: false }),
      });
    }
  }

  // ---- Prerequisites ----------------------------------------------------------------------

  function mapGraphError(error: unknown): never {
    if (error instanceof SkillGraphError) throw new SkillError(error.code, error.message);
    throw error;
  }

  /** Adds the prerequisite `from → to`. Loops and duplicates are rejected. */
  async function addEdge(
    fromSkillId: string,
    toSkillId: string,
    requiredLevel = 1,
    options: ActionOptions = {},
  ): Promise<SkillEdge> {
    const outcome = await repos
      .inTx(async (r) => {
        const from = await requireSkill(r, fromSkillId);
        const to = await requireSkill(r, toSkillId);
        if (from.treeId !== to.treeId) throw new SkillError('cross_tree', 'Another tree');
        const id = await r.skills.insertEdge(
          from.id,
          to.id,
          clampLevel(requiredLevel, from.maxLevel),
        );
        await syncTiers(r, from.treeId);
        const edge = await r.skills.getEdge(id);
        if (!edge) throw new SkillError('not_found', 'Edge vanished');
        return { edge, treeId: from.treeId, name: to.name };
      })
      .catch(mapGraphError);
    changed(outcome.treeId);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_edge_added',
        params: { title: outcome.name },
        undo: () => removeEdge(outcome.edge.id, { record: false }),
        redo: async () => {
          await addEdge(fromSkillId, toSkillId, outcome.edge.requiredLevel, { record: false });
        },
      });
    }
    return outcome.edge;
  }

  async function setEdgeLevel(
    edgeId: string,
    requiredLevel: number,
    options: ActionOptions = {},
  ): Promise<void> {
    const outcome = await repos.inTx(async (r) => {
      const edge = await r.skills.getEdge(edgeId);
      if (!edge) throw new SkillError('not_found', `Edge ${edgeId} not found`);
      const from = await requireSkill(r, edge.fromSkillId);
      const level = clampLevel(requiredLevel, from.maxLevel);
      if (level === edge.requiredLevel) return undefined;
      await r.skills.updateEdgeLevel(edgeId, level);
      const to = await requireSkill(r, edge.toSkillId);
      return { treeId: from.treeId, name: to.name, before: edge.requiredLevel, after: level };
    });
    if (!outcome) return;
    changed(outcome.treeId);
    if (options.record !== false) {
      undo.push({
        kind: 'skill_edge_edited',
        params: { title: outcome.name },
        undo: () => setEdgeLevel(edgeId, outcome.before, { record: false }),
        redo: () => setEdgeLevel(edgeId, outcome.after, { record: false }),
      });
    }
  }

  async function removeEdge(edgeId: string, options: ActionOptions = {}): Promise<void> {
    const outcome = await repos.inTx(async (r) => {
      const edge = await r.skills.getEdge(edgeId);
      if (!edge) return undefined;
      const from = await r.skills.getSkill(edge.fromSkillId);
      const to = await r.skills.getSkill(edge.toSkillId);
      await r.skills.deleteEdge(edgeId);
      if (from) await syncTiers(r, from.treeId);
      return { edge, treeId: from?.treeId ?? null, name: to?.name ?? '' };
    });
    if (!outcome) return;
    changed(outcome.treeId);
    if (options.record !== false) {
      const { edge } = outcome;
      undo.push({
        kind: 'skill_edge_removed',
        params: { title: outcome.name },
        undo: async () => {
          await addEdge(edge.fromSkillId, edge.toSkillId, edge.requiredLevel, { record: false });
        },
        redo: () => removeEdge(outcome.edge.id, { record: false }),
      });
    }
  }

  // ---- Resources --------------------------------------------------------------------------

  /**
   * Ticks or un-ticks a learning resource. Ticking pays `skills.resource_xp` once (profile XP plus
   * the same amount to the skill); un-ticking takes it back.
   */
  async function setResourceDone(
    skillId: string,
    resourceId: string,
    done: boolean,
    options: ActionOptions = {},
  ): Promise<ResourceToggle> {
    const settings = getSettings();
    const date = todayOf();
    const outcome = await repos.inTx(async (r) => {
      const skill = await requireSkill(r, skillId);
      const resources = withResourceIds(skill.resources, () => newId());
      const index = resources.findIndex((resource) => resource.id === resourceId);
      const resource = resources[index];
      if (!resource) throw new SkillError('invalid_resource', 'Resource not found');
      if (resource.done === done) return { changed: false as const, skill, resource };

      resources[index] = { ...resource, done };
      await r.skills.updateSkill(skillId, { resources });
      const sourceId = `${skillId}:${resourceId}`;

      if (!done) {
        const reverted = await r.xp.revertBySource('skill_resource', sourceId);
        return {
          changed: true as const,
          skill,
          resource,
          xp: 0,
          reverted,
          totalXp: await r.xp.totalProfileXp(),
          profile: null,
          skills: null,
          sourceId,
        };
      }
      const reward = settings['skills.resource_xp'];
      const profile = await awardProfileXp(r, settings, {
        amount: reward,
        reason: 'skill_resource',
        sourceType: 'skill_resource',
        sourceId,
        logicalDate: date,
        meta: { skillId, resource: resource.title },
      });
      const skillAward = await awardSkillShares(r, settings, {
        amount: profile.amount,
        reason: 'skill_resource',
        sourceType: 'skill_resource',
        sourceId,
        logicalDate: date,
        links: [{ skillId, weight: 1 }],
        meta: { resource: resource.title },
      });
      return {
        changed: true as const,
        skill,
        resource,
        xp: profile.amount,
        reverted: 0,
        totalXp: profile.totalXp,
        profile,
        skills: skillAward,
        sourceId,
      };
    });

    if (!outcome.changed) return { changed: false, done, xp: 0 };
    changed(outcome.skill.treeId);
    if (outcome.profile) {
      announceAward(bus, outcome.profile, {
        reason: 'skill_resource',
        sourceId: outcome.sourceId,
        logicalDate: date,
      });
    }
    if (outcome.skills) {
      announceSkillAward(bus, outcome.skills, {
        reason: 'skill_resource',
        sourceId: outcome.sourceId,
      });
    }
    if (outcome.reverted !== 0) {
      announceRevert(
        bus,
        { xpReverted: outcome.reverted, totalXp: outcome.totalXp },
        outcome.sourceId,
      );
    }
    if (options.record !== false) {
      undo.push({
        kind: 'skill_resource',
        params: { title: outcome.resource.title },
        undo: async () => {
          await setResourceDone(skillId, resourceId, !done, { record: false });
        },
        redo: async () => {
          await setResourceDone(skillId, resourceId, done, { record: false });
        },
      });
    }
    return { changed: true, done, xp: outcome.xp };
  }

  // ---- Links to tasks and goals -----------------------------------------------------------

  /** Replaces the skills of a task. Past XP is not re-assigned; completions to come use the new links. */
  async function setTaskSkills(
    taskId: string,
    links: readonly SkillLinkInput[],
    options: ActionOptions = {},
  ): Promise<void> {
    const next = normalizeLinks(links);
    const outcome = await repos.inTx(async (r) => {
      const task = await r.tasks.get(taskId);
      if (task?.deletedAt !== null) throw new SkillError('not_found', `Task ${taskId} not found`);
      const previous = await r.skills.rawTaskSkills(taskId);
      if (JSON.stringify(previous) === JSON.stringify(next)) return undefined;
      await assertSkillsLinkable(
        r,
        getSettings(),
        next.map((link) => link.skillId),
        previous.map((link) => link.skillId),
      );
      await r.skills.setTaskSkills(taskId, next);
      return { previous, title: task.title };
    });
    if (!outcome) return;
    bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      undo.push({
        kind: 'skill_links',
        params: { title: outcome.title },
        undo: () => restoreTaskSkills(taskId, outcome.previous),
        redo: () => restoreTaskSkills(taskId, next),
      });
    }
  }

  async function restoreTaskSkills(taskId: string, links: readonly SkillLink[]): Promise<void> {
    await repos.inTx((r) => r.skills.setTaskSkills(taskId, links));
    bus.emit({ type: 'skill.links_changed' });
  }

  async function setGoalSkills(
    goalId: string,
    skillIds: readonly string[],
    options: ActionOptions = {},
  ): Promise<void> {
    const next = [...new Set(skillIds)];
    const outcome = await repos.inTx(async (r) => {
      const goal = await r.goals.get(goalId);
      if (goal?.deletedAt !== null) throw new SkillError('goal_not_found', 'Goal not found');
      for (const id of next) await requireSkill(r, id);
      const previous = await r.skills.rawGoalSkillIds(goalId);
      if (JSON.stringify(previous) === JSON.stringify(next)) return undefined;
      await r.skills.setGoalSkills(goalId, next);
      return { previous, title: goal.title };
    });
    if (!outcome) return;
    bus.emit({ type: 'skill.links_changed' });
    if (options.record !== false) {
      const restore = async (ids: readonly string[]): Promise<void> => {
        await repos.inTx((r) => r.skills.setGoalSkills(goalId, ids));
        bus.emit({ type: 'skill.links_changed' });
      };
      undo.push({
        kind: 'skill_links',
        params: { title: outcome.title },
        undo: () => restore(outcome.previous),
        redo: () => restore(next),
      });
    }
  }

  return {
    todayOf,
    createTree,
    createTreeFromTemplate,
    updateTree,
    deleteTree,
    restoreTree,
    reorderTree,
    createSkill,
    updateSkill,
    moveSkills,
    resetLayout,
    deleteSkill,
    restoreSkill,
    addEdge,
    setEdgeLevel,
    removeEdge,
    setResourceDone,
    setTaskSkills,
    setGoalSkills,
  };
}

export type SkillService = ReturnType<typeof createSkillService>;
