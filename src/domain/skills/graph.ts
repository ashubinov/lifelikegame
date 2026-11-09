/**
 * Pure graph helpers for skill trees: the prerequisite edges form a DAG
 * (docs/02-data-model.md invariant 1).
 */
import type { SkillEdge } from './types';

type EdgeEnds = Pick<SkillEdge, 'fromSkillId' | 'toSkillId'>;

/** `skillId → ids it points to` (dependents) for `forward`, or its prerequisites otherwise. */
function adjacency(edges: readonly EdgeEnds[], forward: boolean): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const edge of edges) {
    const [key, value] = forward
      ? [edge.fromSkillId, edge.toSkillId]
      : [edge.toSkillId, edge.fromSkillId];
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  }
  return map;
}

/** Every skill reachable from `start` by following `next` (start excluded unless in a cycle). */
function reach(start: string, next: ReadonlyMap<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const stack = [...(next.get(start) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return seen;
}

/**
 * Would adding the prerequisite `from → to` create a cycle? True when `from === to` or when `to`
 * already (transitively) depends on... precisely: when `from` is reachable from `to`.
 */
export function wouldCreateCycle(edges: readonly EdgeEnds[], from: string, to: string): boolean {
  if (from === to) return true;
  return reach(to, adjacency(edges, true)).has(from);
}

/** Skills that (transitively) need `skillId`. */
export function descendantsOf(edges: readonly EdgeEnds[], skillId: string): Set<string> {
  return reach(skillId, adjacency(edges, true));
}

/** Skills that `skillId` (transitively) requires. */
export function ancestorsOf(edges: readonly EdgeEnds[], skillId: string): Set<string> {
  return reach(skillId, adjacency(edges, false));
}

/**
 * Prerequisites before dependents (Kahn's algorithm). Ties keep the order of `ids`. Ids that
 * cannot be ordered (a corrupted cycle) are appended at the end instead of being lost.
 */
export function topologicalOrder(ids: readonly string[], edges: readonly EdgeEnds[]): string[] {
  const known = new Set(ids);
  const incoming = new Map<string, number>(ids.map((id) => [id, 0]));
  const outgoing = adjacency(
    edges.filter((edge) => known.has(edge.fromSkillId) && known.has(edge.toSkillId)),
    true,
  );
  for (const targets of outgoing.values()) {
    for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  const queue = ids.filter((id) => incoming.get(id) === 0);
  const order: string[] = [];
  for (const id of queue) {
    order.push(id);
    for (const target of outgoing.get(id) ?? []) {
      const left = (incoming.get(target) ?? 0) - 1;
      incoming.set(target, left);
      if (left === 0) queue.push(target);
    }
  }
  if (order.length < ids.length) {
    const placed = new Set(order);
    for (const id of ids) if (!placed.has(id)) order.push(id);
  }
  return order;
}

/** Longest distance from a root (a skill without prerequisites): the layout's layer. */
export function computeTiers(
  ids: readonly string[],
  edges: readonly EdgeEnds[],
): Map<string, number> {
  const tiers = new Map<string, number>(ids.map((id) => [id, 0]));
  const incoming = adjacency(edges, false);
  for (const id of topologicalOrder(ids, edges)) {
    let tier = 0;
    for (const from of incoming.get(id) ?? []) tier = Math.max(tier, (tiers.get(from) ?? 0) + 1);
    tiers.set(id, tier);
  }
  return tiers;
}
