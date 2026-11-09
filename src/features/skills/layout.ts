/**
 * Automatic layered layout with elkjs (docs/features/skill-tree.md "Tree canvas"). elk is heavy,
 * so it is imported the first time a tree is drawn. If it fails, the pure tier layout stays.
 */
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  tierLayout,
  type LayoutDirection,
  type Point,
} from '@/domain/skills/layout';
import type { Skill, SkillEdge } from '@/domain/skills/types';
import { logger } from '@/services/logger';

interface ElkInstance {
  layout: (graph: unknown) => Promise<{ children?: { id: string; x?: number; y?: number }[] }>;
}

let elk: Promise<ElkInstance> | undefined;

function loadElk(): Promise<ElkInstance> {
  elk ??= import('elkjs/lib/elk.bundled.js').then((module) => {
    // elk is a CommonJS bundle that sets `__esModule`: depending on the bundler (Vite's dev
    // pre-bundling, Rollup, Node) the constructor is `module.default` or `module.default.default`.
    let ctor: unknown = module.default;
    if (typeof ctor !== 'function' && typeof ctor === 'object' && ctor !== null) {
      ctor = (ctor as { default?: unknown }).default;
    }
    if (typeof ctor !== 'function') throw new Error('elkjs did not export a constructor');
    return new (ctor as new () => ElkInstance)();
  });
  return elk;
}

/** Positions for every skill: elk's layered layout, or the tier layout when elk cannot run. */
export async function layoutSkills(
  skills: readonly Pick<Skill, 'id'>[],
  edges: readonly Pick<SkillEdge, 'id' | 'fromSkillId' | 'toSkillId'>[],
  direction: LayoutDirection,
): Promise<Map<string, Point>> {
  if (skills.length === 0) return new Map();
  try {
    const engine = await loadElk();
    const ids = new Set(skills.map((skill) => skill.id));
    const result = await engine.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction === 'TB' ? 'DOWN' : 'RIGHT',
        'elk.spacing.nodeNode': '36',
        'elk.layered.spacing.nodeNodeBetweenLayers': '70',
        'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
        'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      },
      children: skills.map((skill) => ({ id: skill.id, width: NODE_WIDTH, height: NODE_HEIGHT })),
      edges: edges
        .filter((edge) => ids.has(edge.fromSkillId) && ids.has(edge.toSkillId))
        .map((edge) => ({ id: edge.id, sources: [edge.fromSkillId], targets: [edge.toSkillId] })),
    });
    const points = new Map<string, Point>();
    for (const child of result.children ?? []) {
      if (typeof child.x === 'number' && typeof child.y === 'number') {
        points.set(child.id, { x: child.x, y: child.y });
      }
    }
    if (points.size === skills.length) return points;
  } catch (error) {
    logger.warn('elk layout failed, using the tier layout', { reason: String(error) });
  }
  return tierLayout(skills, edges, direction);
}
