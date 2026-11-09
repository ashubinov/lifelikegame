/**
 * Graph data for the Graph page and the local graph (docs/features/notes-and-graph.md "Graph
 * page", docs/obsidian.md "Graph data"). Pure: the page feeds it index rows and renders the result.
 */
import { isInside } from './paths';
import { nameKey } from './text';

export const GRAPH_NODE_TYPES = [
  'note',
  'daily',
  'goal',
  'skill',
  'skill_tree',
  'task',
  'tag',
  'attachment',
] as const;
export type GraphNodeType = (typeof GRAPH_NODE_TYPES)[number];

export type GraphEdgeKind =
  'link' | 'goal_skill' | 'prerequisite' | 'task_goal' | 'entity' | 'tag' | 'embed';

export interface GraphNode {
  id: string;
  label: string;
  type: GraphNodeType;
  /** Vault path of the note, or `null` for entities without a note, tags, tasks, attachments. */
  path: string | null;
  /** Entity id for goal / skill / task nodes. */
  entityId: string | null;
  tags: string[];
  /** Last modification of the file (epoch ms), if known. */
  mtime: number | null;
  /** Inside the app folder (as opposed to the rest of an Obsidian vault). */
  inApp: boolean;
  degree: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphInput {
  notes: {
    id: string;
    path: string;
    title: string;
    kind: string;
    entityType: string | null;
    entityId: string | null;
    tags: readonly string[];
    mtime: number | null;
  }[];
  links: { fromId: string; toId: string | null; kind: string; target: string }[];
  /** note → entity ("this note mentions that goal"). */
  entityLinks: { noteId: string; entityType: string; entityId: string }[];
  goals: { id: string; title: string }[];
  skills: { id: string; name: string }[];
  goalSkills: { goalId: string; skillId: string }[];
  prerequisites: { fromSkillId: string; toSkillId: string }[];
  tasks: { id: string; title: string; goalId: string | null }[];
}

export interface GraphOptions {
  appFolder: string;
  scope: 'app_folder' | 'entire_vault';
  showOrphans: boolean;
  showTasks: boolean;
  showTags: boolean;
  showAttachments: boolean;
  /** Goals and skills (and their relations). */
  showEntities: boolean;
  /** Only notes modified inside this range (epoch ms, inclusive). */
  modifiedFrom?: number | null;
  modifiedTo?: number | null;
}

export const MAX_TASK_NODES = 400;

function nodeTypeOfNote(note: GraphInput['notes'][number]): GraphNodeType {
  if (note.kind === 'daily') return 'daily';
  if (note.kind === 'entity_mirror') {
    if (note.entityType === 'goal') return 'goal';
    if (note.entityType === 'skill') return 'skill';
    if (note.entityType === 'skill_tree') return 'skill_tree';
  }
  return 'note';
}

function pairId(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function buildGraph(input: GraphInput, options: GraphOptions): GraphData {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const mirrorOf = new Map<string, string>(); // "goal:<id>" → note node id

  const inRange = (mtime: number | null): boolean => {
    if (options.modifiedFrom != null && (mtime ?? 0) < options.modifiedFrom) return false;
    if (options.modifiedTo != null && (mtime ?? 0) > options.modifiedTo) return false;
    return true;
  };

  for (const note of input.notes) {
    const inApp = isInside(note.path, options.appFolder);
    if (options.scope === 'app_folder' && !inApp) continue;
    const type = nodeTypeOfNote(note);
    const isEntityNode = type === 'goal' || type === 'skill' || type === 'skill_tree';
    if (isEntityNode && !options.showEntities) continue;
    // Mirrors follow the app, not the file dates: the date filter is for the user's own notes.
    if (!isEntityNode && !inRange(note.mtime)) continue;
    nodes.set(note.id, {
      id: note.id,
      label: note.title,
      type,
      path: note.path,
      entityId: note.entityId,
      tags: [...note.tags],
      mtime: note.mtime,
      inApp,
      degree: 0,
    });
    if (note.entityType && note.entityId)
      mirrorOf.set(`${note.entityType}:${note.entityId}`, note.id);
  }

  const addEdge = (source: string, target: string, kind: GraphEdgeKind): void => {
    if (source === target || !nodes.has(source) || !nodes.has(target)) return;
    const id = pairId(source, target);
    if (!edges.has(id)) edges.set(id, { id, source, target, kind });
  };

  const entityNode = (type: 'goal' | 'skill', id: string, label: string): string | null => {
    if (!options.showEntities) return null;
    const mirrored = mirrorOf.get(`${type}:${id}`);
    if (mirrored) return nodes.has(mirrored) ? mirrored : null;
    const key = `${type}:${id}`;
    if (!nodes.has(key)) {
      nodes.set(key, {
        id: key,
        label,
        type,
        path: null,
        entityId: id,
        tags: [],
        mtime: null,
        inApp: true,
        degree: 0,
      });
    }
    return key;
  };

  // Links between notes (and attachments).
  const attachmentNodes = new Set<string>();
  for (const link of input.links) {
    if (link.toId) {
      addEdge(link.fromId, link.toId, link.kind === 'embed' ? 'embed' : 'link');
    } else if (options.showAttachments && link.kind === 'embed' && nodes.has(link.fromId)) {
      const key = `att:${nameKey(link.target)}`;
      if (!attachmentNodes.has(key)) {
        attachmentNodes.add(key);
        const name = link.target.slice(link.target.lastIndexOf('/') + 1);
        nodes.set(key, {
          id: key,
          label: name,
          type: 'attachment',
          path: null,
          entityId: null,
          tags: [],
          mtime: null,
          inApp: true,
          degree: 0,
        });
      }
      addEdge(link.fromId, key, 'embed');
    }
  }

  if (options.showEntities) {
    const goalById = new Map(input.goals.map((g) => [g.id, g]));
    const skillById = new Map(input.skills.map((s) => [s.id, s]));
    for (const rel of input.goalSkills) {
      const goal = goalById.get(rel.goalId);
      const skill = skillById.get(rel.skillId);
      if (!goal || !skill) continue;
      const a = entityNode('goal', goal.id, goal.title);
      const b = entityNode('skill', skill.id, skill.name);
      if (a && b) addEdge(a, b, 'goal_skill');
    }
    for (const rel of input.prerequisites) {
      const from = skillById.get(rel.fromSkillId);
      const to = skillById.get(rel.toSkillId);
      if (!from || !to) continue;
      const a = entityNode('skill', from.id, from.name);
      const b = entityNode('skill', to.id, to.name);
      if (a && b) addEdge(a, b, 'prerequisite');
    }
    for (const link of input.entityLinks) {
      if (link.entityType !== 'goal' && link.entityType !== 'skill') continue;
      const target = mirrorOf.get(`${link.entityType}:${link.entityId}`);
      if (target) addEdge(link.noteId, target, 'entity');
    }
  }

  if (options.showTasks && options.showEntities) {
    const goalById = new Map(input.goals.map((g) => [g.id, g]));
    let count = 0;
    for (const task of input.tasks) {
      if (!task.goalId || count >= MAX_TASK_NODES) continue;
      const goal = goalById.get(task.goalId);
      if (!goal) continue;
      const goalNode = entityNode('goal', goal.id, goal.title);
      if (!goalNode) continue;
      count += 1;
      const key = `task:${task.id}`;
      nodes.set(key, {
        id: key,
        label: task.title,
        type: 'task',
        path: null,
        entityId: task.id,
        tags: [],
        mtime: null,
        inApp: true,
        degree: 0,
      });
      addEdge(key, goalNode, 'task_goal');
    }
  }

  if (options.showTags) {
    for (const note of input.notes) {
      const node = nodes.get(note.id);
      if (!node) continue;
      for (const tag of note.tags) {
        const key = `tag:${nameKey(tag)}`;
        if (!nodes.has(key)) {
          nodes.set(key, {
            id: key,
            label: `#${tag}`,
            type: 'tag',
            path: null,
            entityId: null,
            tags: [],
            mtime: null,
            inApp: true,
            degree: 0,
          });
        }
        addEdge(note.id, key, 'tag');
      }
    }
  }

  const degree = new Map<string, number>();
  for (const edge of edges.values()) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  for (const node of nodes.values()) node.degree = degree.get(node.id) ?? 0;

  if (!options.showOrphans) {
    for (const [id, node] of nodes) if (node.degree === 0) nodes.delete(id);
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** The node and everything within `depth` steps of it (links followed in both directions). */
export function localSubgraph(data: GraphData, centerId: string, depth: number): GraphData {
  if (!data.nodes.some((n) => n.id === centerId)) return { nodes: [], edges: [] };
  const adjacent = new Map<string, string[]>();
  for (const edge of data.edges) {
    adjacent.set(edge.source, [...(adjacent.get(edge.source) ?? []), edge.target]);
    adjacent.set(edge.target, [...(adjacent.get(edge.target) ?? []), edge.source]);
  }
  const seen = new Set([centerId]);
  let frontier = [centerId];
  for (let step = 0; step < depth; step += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const other of adjacent.get(id) ?? []) {
        if (!seen.has(other)) {
          seen.add(other);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  return {
    nodes: data.nodes.filter((n) => seen.has(n.id)),
    edges: data.edges.filter((e) => seen.has(e.source) && seen.has(e.target)),
  };
}

/** Node radius from its number of links, clamped (docs: "size scales with degree, clamped"). */
export function nodeSize(degree: number, scale = 1): number {
  return Math.min(16, 3 + Math.sqrt(Math.max(0, degree)) * 2) * scale;
}

// ---- Groups and search ---------------------------------------------------------------------------

export interface GraphGroup {
  query: string;
  color: string;
}

export type NodePredicate = (node: GraphNode) => boolean;

/**
 * A group query such as `path:Journal tag:#rust type:goal` (all parts must match); a bare word
 * matches the title. An empty query matches nothing.
 */
export function parseGroupQuery(query: string): NodePredicate {
  const parts = query.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return () => false;
  const tests: NodePredicate[] = parts.map((part) => {
    const colon = part.indexOf(':');
    const key = colon > 0 ? part.slice(0, colon).toLowerCase() : '';
    const value = colon > 0 ? part.slice(colon + 1) : part;
    switch (key) {
      case 'path':
        return (node) => node.path !== null && nameKey(node.path).includes(nameKey(value));
      case 'tag': {
        const wanted = nameKey(value.replace(/^#/, ''));
        return (node) =>
          node.tags.some((tag) => {
            const k = nameKey(tag);
            return k === wanted || k.startsWith(`${wanted}/`);
          });
      }
      case 'type':
        return (node) => node.type === value.toLowerCase();
      case 'file':
        return (node) => nameKey(node.label).includes(nameKey(value));
      default:
        return (node) => nameKey(node.label).includes(nameKey(part));
    }
  });
  return (node) => tests.every((test) => test(node));
}

/** The colour of the first group that matches the node, or `null`. */
export function groupColor(node: GraphNode, groups: readonly GraphGroup[]): string | null {
  for (const group of groups) {
    if (parseGroupQuery(group.query)(node)) return group.color;
  }
  return null;
}

/** The ids of nodes matching a search box text (title or path). */
export function searchNodes(data: GraphData, text: string): Set<string> {
  const key = nameKey(text);
  if (key === '') return new Set();
  return new Set(
    data.nodes
      .filter(
        (n) => nameKey(n.label).includes(key) || (n.path !== null && nameKey(n.path).includes(key)),
      )
      .map((n) => n.id),
  );
}
