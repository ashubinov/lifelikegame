/**
 * Layered fallback layout and the nested outline of a tree.
 *
 * The canvas uses elkjs for its layered layout; this pure version places skills by tier on a grid.
 * It is what the first frame shows while elk is still working, and what remains if elk fails.
 */
import { computeTiers } from './graph';
import type { Skill, SkillEdge } from './types';

export const NODE_WIDTH = 190;
export const NODE_HEIGHT = 64;

export type LayoutDirection = 'TB' | 'LR';

export interface Point {
  x: number;
  y: number;
}

const GAP_ACROSS = 36;
const GAP_BETWEEN_LAYERS = 70;

/** Layers by tier; inside a layer skills keep the order of `skills`. */
export function tierLayout(
  skills: readonly Pick<Skill, 'id'>[],
  edges: readonly Pick<SkillEdge, 'fromSkillId' | 'toSkillId'>[],
  direction: LayoutDirection,
): Map<string, Point> {
  const tiers = computeTiers(
    skills.map((skill) => skill.id),
    edges,
  );
  const layers = new Map<number, string[]>();
  for (const skill of skills) {
    const tier = tiers.get(skill.id) ?? 0;
    const layer = layers.get(tier);
    if (layer) layer.push(skill.id);
    else layers.set(tier, [skill.id]);
  }
  const widest = Math.max(1, ...[...layers.values()].map((layer) => layer.length));
  const across = direction === 'TB' ? NODE_WIDTH : NODE_HEIGHT;
  const along = direction === 'TB' ? NODE_HEIGHT : NODE_WIDTH;
  const span = widest * across + (widest - 1) * GAP_ACROSS;

  const points = new Map<string, Point>();
  for (const [tier, ids] of layers) {
    const used = ids.length * across + (ids.length - 1) * GAP_ACROSS;
    const offset = (span - used) / 2;
    ids.forEach((id, index) => {
      const a = offset + index * (across + GAP_ACROSS);
      const b = tier * (along + GAP_BETWEEN_LAYERS);
      points.set(id, direction === 'TB' ? { x: a, y: b } : { x: b, y: a });
    });
  }
  return points;
}

export interface OutlineNode {
  skill: Skill;
  children: OutlineNode[];
  /** Prerequisites other than the parent this skill is nested under. */
  otherPrerequisites: Skill[];
}

/**
 * A nested list for accessibility and big trees: every skill appears once, under the prerequisite
 * with the shallowest tier (ties: first in `skills`). Skills without prerequisites are roots.
 */
export function buildOutline(skills: readonly Skill[], edges: readonly SkillEdge[]): OutlineNode[] {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const tiers = computeTiers(
    skills.map((skill) => skill.id),
    edges,
  );
  const order = new Map(skills.map((skill, index) => [skill.id, index]));
  const prerequisites = new Map<string, Skill[]>();
  for (const edge of edges) {
    const from = byId.get(edge.fromSkillId);
    if (!from || !byId.has(edge.toSkillId)) continue;
    const list = prerequisites.get(edge.toSkillId) ?? [];
    list.push(from);
    prerequisites.set(edge.toSkillId, list);
  }

  const nodes = new Map<string, OutlineNode>(
    skills.map((skill) => [skill.id, { skill, children: [], otherPrerequisites: [] }]),
  );
  const roots: OutlineNode[] = [];
  for (const skill of skills) {
    const node = nodes.get(skill.id);
    if (!node) continue;
    const parents = [...(prerequisites.get(skill.id) ?? [])].sort(
      (a, b) =>
        (tiers.get(a.id) ?? 0) - (tiers.get(b.id) ?? 0) ||
        (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
    );
    const parent = parents[0];
    const parentNode = parent ? nodes.get(parent.id) : undefined;
    if (!parentNode) {
      roots.push(node);
      continue;
    }
    node.otherPrerequisites = parents.slice(1);
    parentNode.children.push(node);
  }
  return roots;
}
