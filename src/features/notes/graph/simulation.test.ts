import { describe, expect, it } from 'vitest';
import {
  createSimulation,
  createSimulationHost,
  DRAG_ALPHA,
  STATIC_TICKS,
  type SimForces,
  type SimLink,
  type SimNode,
  type SimReply,
  type SimRequest,
} from './simulation';

const FORCES: SimForces = { repulsion: 10, gravity: 1, linkDistance: 10 };

/** Two triangles joined by one edge, plus a lone node; seeded on a small deterministic spiral. */
function sample(): { nodes: SimNode[]; links: SimLink[] } {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'lone'];
  const nodes = ids.map((id, i) => ({
    id,
    x: Math.cos(i * 2.4) * (5 + i * 3),
    y: Math.sin(i * 2.4) * (5 + i * 3),
    r: 5,
  }));
  const links = [
    ['a', 'b'],
    ['b', 'c'],
    ['c', 'a'],
    ['d', 'e'],
    ['e', 'f'],
    ['f', 'd'],
    ['c', 'd'],
  ].map(([source, target]) => ({ source: source ?? '', target: target ?? '' }));
  return { nodes, links };
}

function layout(sim: ReturnType<typeof createSimulation>): Map<string, { x: number; y: number }> {
  const positions = sim.positions();
  return new Map(
    sim.order().map((id, i) => [id, { x: positions[i * 2] ?? 0, y: positions[i * 2 + 1] ?? 0 }]),
  );
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe('graph simulation', () => {
  it('settles into a layout where linked nodes are closer than unlinked ones', () => {
    const { nodes, links } = sample();
    const sim = createSimulation(nodes, links, FORCES);
    expect(sim.settled()).toBe(false);
    sim.tick(STATIC_TICKS);
    expect(sim.settled()).toBe(true);

    const at = layout(sim);
    for (const point of at.values()) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
    const get = (id: string): { x: number; y: number } => at.get(id) ?? { x: 0, y: 0 };
    const linked = links.map((l) => distance(get(l.source), get(l.target)));
    const acrossClusters = [
      distance(get('a'), get('e')),
      distance(get('a'), get('f')),
      distance(get('b'), get('e')),
      distance(get('b'), get('f')),
    ];
    const mean = (values: number[]): number => values.reduce((s, v) => s + v, 0) / values.length;
    expect(mean(linked)).toBeLessThan(mean(acrossClusters));
    // Nobody sits on top of anybody else.
    const ids = [...at.keys()];
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        expect(distance(get(ids[i] ?? ''), get(ids[j] ?? ''))).toBeGreaterThan(8);
      }
    }
  });

  it('keeps the graph together: gravity holds a lone node near the rest', () => {
    const { nodes, links } = sample();
    const sim = createSimulation(nodes, links, FORCES);
    sim.tick(STATIC_TICKS);
    const lone = layout(sim).get('lone') ?? { x: 0, y: 0 };
    expect(Math.hypot(lone.x, lone.y)).toBeLessThan(400);
  });

  it('a longer link distance spreads linked nodes further apart', () => {
    const spreadWith = (linkDistance: number): number => {
      const { nodes, links } = sample();
      const sim = createSimulation(nodes, links, { ...FORCES, linkDistance });
      sim.tick(STATIC_TICKS);
      const at = layout(sim);
      const a = at.get('a') ?? { x: 0, y: 0 };
      const b = at.get('b') ?? { x: 0, y: 0 };
      return distance(a, b);
    };
    expect(spreadWith(30)).toBeGreaterThan(spreadWith(5) * 1.5);
  });

  it('holds a dragged node at the pointer, stays warm, and cools down after the release', () => {
    const { nodes, links } = sample();
    const sim = createSimulation(nodes, links, FORCES);
    sim.tick(STATIC_TICKS);
    const before = layout(sim).get('b') ?? { x: 0, y: 0 };

    sim.drag('a', 300, 300);
    sim.tick(60);
    const during = layout(sim);
    expect(during.get('a')).toEqual({ x: 300, y: 300 });
    expect(sim.settled()).toBe(false);
    expect(sim.alpha()).toBeGreaterThan(DRAG_ALPHA * 0.9);
    // The neighbour is pulled along.
    expect(distance(during.get('b') ?? before, before)).toBeGreaterThan(20);

    sim.release('a');
    sim.tick(STATIC_TICKS);
    expect(sim.settled()).toBe(true);
    // Not pinned: the node went back towards the others.
    const after = layout(sim).get('a') ?? { x: 0, y: 0 };
    expect(Math.hypot(after.x - 300, after.y - 300)).toBeGreaterThan(50);
  });

  it('keeps the positions of known nodes when the node list changes', () => {
    const { nodes, links } = sample();
    const sim = createSimulation(nodes, links, FORCES);
    sim.tick(STATIC_TICKS);
    const before = layout(sim);

    const kept = nodes.filter((n) => n.id !== 'lone').map((n) => ({ ...n, x: 999, y: 999 }));
    const added: SimNode = { id: 'new', x: 1, y: 2, r: 5 };
    sim.update([...kept, added], [...links, { source: 'new', target: 'a' }]);
    const after = layout(sim);
    expect(sim.order()).toEqual([...kept.map((n) => n.id), 'new']);
    expect(after.has('lone')).toBe(false);
    expect(after.get('new')).toEqual({ x: 1, y: 2 });
    for (const node of kept) {
      const was = before.get(node.id) ?? { x: 0, y: 0 };
      const now = after.get(node.id) ?? { x: 1e9, y: 1e9 };
      expect(distance(was, now)).toBeLessThan(1e-3);
    }
    // Links to nodes that are gone are dropped instead of throwing.
    expect(() => {
      sim.update(kept, [{ source: 'new', target: 'a' }, ...links]);
      sim.tick(5);
    }).not.toThrow();
  });
});

describe('simulation host', () => {
  /** A host whose timer is stepped by hand. */
  function harness() {
    const replies: SimReply[] = [];
    let pending: (() => void) | null = null;
    const host = createSimulationHost(
      (reply) => replies.push(reply),
      (callback) => {
        pending = callback;
        return 1;
      },
      () => {
        pending = null;
      },
    );
    const runTimers = (max = 10_000): number => {
      let ran = 0;
      while (pending && ran < max) {
        const callback = pending;
        pending = null;
        callback();
        ran += 1;
      }
      return ran;
    };
    return { host, replies, runTimers, hasTimer: () => pending !== null };
  }

  const init = (animate: boolean): SimRequest => ({
    type: 'init',
    generation: 1,
    ...sample(),
    forces: FORCES,
    animate,
  });

  it('animated: reports every tick and stops by itself once the layout has cooled down', () => {
    const h = harness();
    h.host.handle(init(true));
    expect(h.replies).toHaveLength(0);
    const ticks = h.runTimers();
    expect(ticks).toBeGreaterThan(100);
    expect(ticks).toBeLessThan(400);
    expect(h.replies).toHaveLength(ticks);
    expect(h.replies.at(-1)?.settled).toBe(true);
    expect(h.replies.slice(0, -1).every((reply) => !reply.settled)).toBe(true);
    expect(h.hasTimer()).toBe(false);
    expect(h.replies[0]?.positions).toHaveLength(sample().nodes.length * 2);
  });

  it('static: computes the whole layout at once and reports a single time', () => {
    const h = harness();
    h.host.handle(init(false));
    expect(h.replies).toHaveLength(1);
    expect(h.replies[0]?.settled).toBe(true);
    expect(h.hasTimer()).toBe(false);
  });

  it('warms up again when forces change, and echoes the generation of the node list', () => {
    const h = harness();
    h.host.handle(init(true));
    h.runTimers();
    const settledAt = h.replies.length;
    expect(h.replies.at(-1)?.generation).toBe(1);

    h.host.handle({ type: 'forces', forces: { ...FORCES, repulsion: 40 } });
    expect(h.hasTimer()).toBe(true);
    expect(h.runTimers()).toBeGreaterThan(20);
    expect(h.replies.length).toBeGreaterThan(settledAt);
    expect(h.replies.at(-1)?.generation).toBe(1);

    const { nodes, links } = sample();
    h.host.handle({ type: 'update', generation: 7, nodes: nodes.slice(0, 3), links });
    h.runTimers();
    expect(h.replies.at(-1)?.generation).toBe(7);
    expect(h.replies.at(-1)?.alpha).toBeLessThan(0.001);
    expect(h.replies.at(-1)?.positions).toHaveLength(6);
  });

  it('keeps ticking while a node is dragged and winds down after the release', () => {
    const h = harness();
    h.host.handle(init(true));
    h.runTimers();
    h.host.handle({ type: 'drag', id: 'a', x: 200, y: 0 });
    // Held warm: it would run for ever, so step a bounded number of ticks.
    expect(h.runTimers(500)).toBe(500);
    expect(h.replies.at(-1)?.settled).toBe(false);
    h.host.handle({ type: 'release', id: 'a' });
    h.runTimers();
    expect(h.replies.at(-1)?.settled).toBe(true);
    expect(h.hasTimer()).toBe(false);
  });

  it('static: a drag only moves the node itself', () => {
    const h = harness();
    h.host.handle(init(false));
    h.host.handle({ type: 'drag', id: 'a', x: 500, y: 500 });
    h.host.handle({ type: 'release', id: 'a' });
    expect(h.hasTimer()).toBe(false);
    expect(h.replies).toHaveLength(1);
  });

  it('stop cancels the loop', () => {
    const h = harness();
    h.host.handle(init(true));
    expect(h.hasTimer()).toBe(true);
    h.host.handle({ type: 'stop' });
    expect(h.hasTimer()).toBe(false);
    expect(h.runTimers()).toBe(0);
  });
});
