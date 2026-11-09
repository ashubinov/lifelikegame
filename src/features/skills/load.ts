/**
 * Everything the skill screens need in ONE read: trees, skills, edges, XP totals and the derived
 * statuses. Switching trees, the canvas, the list and the detail panel never hit the database again.
 */
import type { TxRepositories } from '@/db/instance';
import {
  computeSkillStatuses,
  nextRecommendedSkills,
  treeStats,
  type Recommendation,
  type SkillStatus,
  type TreeStats,
} from '@/domain/skills/state';
import type { SkillCurve } from '@/domain/skills/levels';
import type { Skill, SkillEdge, SkillTree } from '@/domain/skills/types';

export interface SkillGraphData {
  skills: Skill[];
  edges: SkillEdge[];
  xp: Map<string, number>;
  statuses: Map<string, SkillStatus>;
}

/** Skills, edges and statuses of every live tree (what XP awards and strict locks look at). */
export async function loadSkillGraph(
  r: Pick<TxRepositories, 'skills'>,
  curve: SkillCurve,
): Promise<SkillGraphData> {
  const skills = await r.skills.listSkills();
  const edges = await r.skills.listEdges();
  const xp = await r.skills.xpTotals();
  return { skills, edges, xp, statuses: computeSkillStatuses(skills, edges, xp, curve) };
}

export interface TreeView {
  tree: SkillTree;
  skills: Skill[];
  edges: SkillEdge[];
  stats: TreeStats;
  recommendations: Recommendation[];
}

export interface SkillsSnapshot {
  trees: TreeView[];
  /** Every live skill of every tree. */
  skills: Skill[];
  statuses: Map<string, SkillStatus>;
  /** `goalId`s linked to each skill (for the detail panel). */
  goalsBySkill: Map<string, string[]>;
}

export async function loadSkillsSnapshot(
  r: Pick<TxRepositories, 'skills'>,
  curve: SkillCurve,
): Promise<SkillsSnapshot> {
  const trees = await r.skills.listTrees();
  const graph = await loadSkillGraph(r, curve);
  const goalsBySkill = await r.skills.goalsOfSkills(graph.skills.map((skill) => skill.id));
  const views = trees.map((tree): TreeView => {
    const skills = graph.skills.filter((skill) => skill.treeId === tree.id);
    const ids = new Set(skills.map((skill) => skill.id));
    const edges = graph.edges.filter((edge) => ids.has(edge.fromSkillId));
    return {
      tree,
      skills,
      edges,
      stats: treeStats(skills, graph.statuses),
      recommendations: nextRecommendedSkills(skills, edges, graph.statuses, curve),
    };
  });
  return { trees: views, skills: graph.skills, statuses: graph.statuses, goalsBySkill };
}
