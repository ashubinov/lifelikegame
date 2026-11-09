/**
 * Skill states (docs/04-gamification.md §3): computed, never stored.
 *
 * - `locked`      some prerequisite `(from → this)` has a level below the required one;
 * - `available`   unlocked, 0 XP;
 * - `in_progress` unlocked, XP > 0, not mastered;
 * - `mastered`    unlocked and at max level.
 *
 * XP earned while a skill is locked is kept ("banked") and counts as soon as it unlocks. Until
 * then the skill counts as level 0 for everything that depends on it, so unlocking a chain
 * evaluates prerequisites before dependents (topological order).
 */
import { computeTiers, topologicalOrder } from './graph';
import { skillLevelInfo, skillXpForLevel, type SkillCurve, type SkillLevelInfo } from './levels';
import type { Skill, SkillEdge } from './types';

export const SKILL_STATES = ['locked', 'available', 'in_progress', 'mastered'] as const;
export type SkillState = (typeof SKILL_STATES)[number];

export interface UnmetPrerequisite {
  fromSkillId: string;
  requiredLevel: number;
  /** The prerequisite's effective level right now. */
  currentLevel: number;
}

export interface SkillStatus {
  skillId: string;
  state: SkillState;
  /** Ledger total for the skill (live events), never negative. */
  xp: number;
  /** Level data for `xp`; for a locked skill this is what it will be once unlocked. */
  info: SkillLevelInfo;
  /** The level other skills see: 0 while locked, `info.level` otherwise. */
  effectiveLevel: number;
  /** XP waiting behind a lock (0 when unlocked). */
  bankedXp: number;
  unmet: UnmetPrerequisite[];
}

/** Prerequisite edges of `skillId` whose source is below the required level. */
export function unmetPrerequisites(
  skillId: string,
  edges: readonly SkillEdge[],
  levels: ReadonlyMap<string, number>,
): UnmetPrerequisite[] {
  const unmet: UnmetPrerequisite[] = [];
  for (const edge of edges) {
    if (edge.toSkillId !== skillId) continue;
    const currentLevel = levels.get(edge.fromSkillId) ?? 0;
    if (currentLevel < edge.requiredLevel) {
      unmet.push({
        fromSkillId: edge.fromSkillId,
        requiredLevel: edge.requiredLevel,
        currentLevel,
      });
    }
  }
  return unmet;
}

/** The state implied by the pieces: lock beats everything, then mastery, then XP. */
export function skillState(input: {
  unmet: readonly unknown[];
  xp: number;
  mastered: boolean;
}): SkillState {
  if (input.unmet.length > 0) return 'locked';
  if (input.mastered) return 'mastered';
  return input.xp > 0 ? 'in_progress' : 'available';
}

/**
 * Statuses of every skill of a tree (or of all trees: edges only connect skills of one tree).
 * `xpBySkill` is the ledger total per skill; missing skills have 0 XP.
 */
export function computeSkillStatuses(
  skills: readonly Pick<Skill, 'id' | 'maxLevel'>[],
  edges: readonly SkillEdge[],
  xpBySkill: ReadonlyMap<string, number>,
  curve: SkillCurve,
): Map<string, SkillStatus> {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const relevant = edges.filter((edge) => byId.has(edge.fromSkillId) && byId.has(edge.toSkillId));
  const effective = new Map<string, number>();
  const statuses = new Map<string, SkillStatus>();

  for (const id of topologicalOrder(
    skills.map((skill) => skill.id),
    relevant,
  )) {
    const skill = byId.get(id);
    if (!skill) continue;
    const xp = Math.max(0, xpBySkill.get(id) ?? 0);
    const info = skillLevelInfo(xp, skill.maxLevel, curve);
    const unmet = unmetPrerequisites(id, relevant, effective);
    const state = skillState({ unmet, xp, mastered: info.mastered });
    const effectiveLevel = state === 'locked' ? 0 : info.level;
    effective.set(id, effectiveLevel);
    statuses.set(id, {
      skillId: id,
      state,
      xp,
      info,
      effectiveLevel,
      bankedXp: state === 'locked' ? xp : 0,
      unmet,
    });
  }
  return statuses;
}

/** `Σ min(level_i, max_i) / Σ max_i` over unlocked levels; 0 for an empty tree. */
export function treeProgress(
  skills: readonly Pick<Skill, 'id' | 'maxLevel'>[],
  statuses: ReadonlyMap<string, SkillStatus>,
): number {
  let have = 0;
  let total = 0;
  for (const skill of skills) {
    total += skill.maxLevel;
    have += Math.min(statuses.get(skill.id)?.effectiveLevel ?? 0, skill.maxLevel);
  }
  return total === 0 ? 0 : have / total;
}

export interface TreeStats {
  total: number;
  mastered: number;
  inProgress: number;
  available: number;
  locked: number;
  progress: number;
}

export function treeStats(
  skills: readonly Pick<Skill, 'id' | 'maxLevel'>[],
  statuses: ReadonlyMap<string, SkillStatus>,
): TreeStats {
  const stats: TreeStats = {
    total: skills.length,
    mastered: 0,
    inProgress: 0,
    available: 0,
    locked: 0,
    progress: treeProgress(skills, statuses),
  };
  for (const skill of skills) {
    switch (statuses.get(skill.id)?.state ?? 'available') {
      case 'mastered':
        stats.mastered += 1;
        break;
      case 'in_progress':
        stats.inProgress += 1;
        break;
      case 'available':
        stats.available += 1;
        break;
      case 'locked':
        stats.locked += 1;
        break;
    }
  }
  return stats;
}

export interface Recommendation {
  skillId: string;
  /** Dependents that this skill would unlock by reaching its required level. */
  unlocks: string[];
  /** XP still needed to unlock the nearest dependent; `null` if nothing waits on this skill. */
  xpToUnlock: number | null;
}

/**
 * What to practise next (docs/features/skill-tree.md): available or in-progress skills, those whose
 * dependents unlock soonest first. A dependent only counts when this prerequisite is the last
 * thing missing for it. Skills nothing waits on follow, in-progress before untouched.
 */
export function nextRecommendedSkills(
  skills: readonly Pick<Skill, 'id' | 'maxLevel'>[],
  edges: readonly SkillEdge[],
  statuses: ReadonlyMap<string, SkillStatus>,
  curve: SkillCurve,
  limit = 5,
): Recommendation[] {
  const tiers = computeTiers(
    skills.map((skill) => skill.id),
    edges,
  );
  const candidates = skills.filter((skill) => {
    const state = statuses.get(skill.id)?.state;
    return state === 'available' || state === 'in_progress';
  });

  const rows = candidates.map((skill) => {
    const status = statuses.get(skill.id);
    const unlocks: string[] = [];
    let best: number | null = null;
    for (const edge of edges) {
      if (edge.fromSkillId !== skill.id) continue;
      const dependent = statuses.get(edge.toSkillId);
      if (dependent?.state !== 'locked') continue;
      const stillMissing = dependent.unmet.filter((u) => u.fromSkillId !== skill.id);
      if (stillMissing.length > 0) continue;
      if (edge.requiredLevel > skill.maxLevel) continue;
      const need = Math.max(0, skillXpForLevel(edge.requiredLevel, curve) - (status?.xp ?? 0));
      unlocks.push(edge.toSkillId);
      best = best === null ? need : Math.min(best, need);
    }
    return {
      skillId: skill.id,
      unlocks,
      xpToUnlock: best,
      inProgress: status?.state === 'in_progress',
      tier: tiers.get(skill.id) ?? 0,
    };
  });

  rows.sort((a, b) => {
    const aUnlocks = a.xpToUnlock !== null;
    const bUnlocks = b.xpToUnlock !== null;
    if (aUnlocks !== bUnlocks) return aUnlocks ? -1 : 1;
    if (aUnlocks && bUnlocks && a.xpToUnlock !== b.xpToUnlock) {
      return (a.xpToUnlock ?? 0) - (b.xpToUnlock ?? 0);
    }
    if (a.inProgress !== b.inProgress) return a.inProgress ? -1 : 1;
    return a.tier - b.tier;
  });

  return rows.slice(0, limit).map(({ skillId, unlocks, xpToUnlock }) => ({
    skillId,
    unlocks,
    xpToUnlock,
  }));
}
