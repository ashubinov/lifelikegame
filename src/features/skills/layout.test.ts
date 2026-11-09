import { describe, expect, it } from 'vitest';
import { NODE_HEIGHT, NODE_WIDTH, type LayoutDirection } from '@/domain/skills/layout';
import { layoutSkills } from './layout';

/** A deterministic pseudo-random DAG: every skill depends on up to three earlier ones. */
function bigTree(count: number) {
  let seed = 7;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const skills = Array.from({ length: count }, (_, i) => ({ id: `s${String(i)}` }));
  const edges: { id: string; fromSkillId: string; toSkillId: string }[] = [];
  for (let i = 1; i < count; i += 1) {
    const parents = new Set<number>();
    const wanted = 1 + Math.floor(next() * 3);
    for (let k = 0; k < wanted; k += 1) parents.add(Math.floor(next() * i));
    for (const parent of parents) {
      edges.push({
        id: `e${String(parent)}-${String(i)}`,
        fromSkillId: `s${String(parent)}`,
        toSkillId: `s${String(i)}`,
      });
    }
  }
  return { skills, edges };
}

describe.each<LayoutDirection>(['TB', 'LR'])('layoutSkills (%s)', (direction) => {
  it('lays out 60 skills without overlaps, prerequisites before dependents', async () => {
    const { skills, edges } = bigTree(60);
    const started = performance.now();
    const points = await layoutSkills(skills, edges, direction);
    const took = performance.now() - started;

    expect(points.size).toBe(60);
    expect(took).toBeLessThan(5000);

    const rects = [...points.values()];
    for (const point of rects) {
      expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        if (!a || !b) continue;
        const apart =
          Math.abs(a.x - b.x) >= NODE_WIDTH - 0.5 || Math.abs(a.y - b.y) >= NODE_HEIGHT - 0.5;
        expect(apart, `nodes ${String(i)} and ${String(j)} overlap`).toBe(true);
      }
    }
    for (const edge of edges) {
      const from = points.get(edge.fromSkillId);
      const to = points.get(edge.toSkillId);
      if (!from || !to) throw new Error('missing position');
      if (direction === 'TB') expect(to.y).toBeGreaterThan(from.y);
      else expect(to.x).toBeGreaterThan(from.x);
    }
  });

  it('handles an empty and a single-skill tree', async () => {
    expect((await layoutSkills([], [], direction)).size).toBe(0);
    expect((await layoutSkills([{ id: 'a' }], [], direction)).get('a')).toBeDefined();
  });
});
