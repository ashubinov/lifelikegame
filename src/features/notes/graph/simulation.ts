/**
 * The layout of the note graph: one continuous force simulation (d3-force), as in Obsidian.
 *
 * Nodes have velocities with friction and the simulation has a "temperature" (`alpha`) that cools
 * down by itself and is warmed up again by whatever the user does — dragging a node, moving a
 * force slider, changing a filter. The very same simulation serves the first layout, the drag and
 * the sliders, so nothing ever switches force models under the user's hand.
 *
 * This module has no DOM and no timers: `createSimulationHost` is driven by messages and by a
 * `schedule` function, so it runs unchanged inside the Web Worker, inline on the main thread
 * (where workers are unavailable) and in unit tests.
 */
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';

export interface SimNode {
  id: string;
  x: number;
  y: number;
  /** Radius, for the collision force. */
  r: number;
}

export interface SimLink {
  source: string;
  target: string;
}

/** The user-facing force settings (`graph.repulsion`, `graph.gravity`, `graph.link_distance`). */
export interface SimForces {
  repulsion: number;
  gravity: number;
  linkDistance: number;
}

// How the settings map to d3 forces. Tuned so the defaults (10 / 1 / 10) give a compact graph
// whose nodes do not touch.
const REPULSION_UNIT = 15;
const LINK_DISTANCE_UNIT = 4;
const GRAVITY_UNIT = 0.1;
/** Beyond this distance nodes stop repelling each other, so far-away clusters do not drift apart. */
const REPULSION_REACH = 250;
const COLLIDE_PADDING = 2;

/** `alpha` a simulation is warmed up to when its forces or its nodes change. */
export const REHEAT_FORCES = 0.3;
export const REHEAT_UPDATE = 0.5;
/** While a node is dragged the simulation is held at this temperature. */
export const DRAG_ALPHA = 0.3;
/** Ticks run at once when the layout is not animated. */
export const STATIC_TICKS = 300;

interface Datum extends SimulationNodeDatum {
  id: string;
  r: number;
}
type LinkDatum = SimulationLinkDatum<Datum>;

export interface GraphSimulation {
  /** Advances the simulation by `count` ticks. */
  tick(count?: number): void;
  /** `x, y` pairs in the order of the current node list. */
  positions(): Float32Array;
  /** Ids in the order `positions()` uses. */
  order(): string[];
  alpha(): number;
  /** Cooled down (and nothing is being dragged): further ticks would not move anything. */
  settled(): boolean;
  setForces(forces: SimForces): void;
  /** Pins a node to a point and keeps the simulation warm. */
  drag(id: string, x: number, y: number): void;
  /** Lets a dragged node go: the layout relaxes back to equilibrium. */
  release(id: string): void;
  /** Moves a node without warming anything up (a drag in a non-animated graph). */
  place(id: string, x: number, y: number): void;
  /** New node and link lists; nodes that are already known keep their position and velocity. */
  update(nodes: readonly SimNode[], links: readonly SimLink[]): void;
  reheat(alpha: number): void;
}

export function createSimulation(
  nodes: readonly SimNode[],
  links: readonly SimLink[],
  forces: SimForces,
): GraphSimulation {
  let data: Datum[] = nodes.map((node) => ({ ...node }));
  let byId = new Map(data.map((node) => [node.id, node]));
  const dragging = new Set<string>();

  const liveLinks = (list: readonly SimLink[]): LinkDatum[] =>
    list
      .filter((link) => byId.has(link.source) && byId.has(link.target))
      .map((link) => ({ source: link.source, target: link.target }));

  const linkForce = forceLink<Datum, LinkDatum>(liveLinks(links)).id((node) => node.id);
  const charge = forceManyBody<Datum>().distanceMax(REPULSION_REACH).theta(0.9);
  const pullX = forceX<Datum>(0);
  const pullY = forceY<Datum>(0);
  const collide = forceCollide<Datum>((node) => node.r + COLLIDE_PADDING).iterations(1);

  const applyForces = (f: SimForces): void => {
    charge.strength(-f.repulsion * REPULSION_UNIT);
    linkForce.distance(f.linkDistance * LINK_DISTANCE_UNIT);
    pullX.strength(f.gravity * GRAVITY_UNIT);
    pullY.strength(f.gravity * GRAVITY_UNIT);
  };
  applyForces(forces);

  // `.stop()`: the host decides when to tick; d3's own timer is never used.
  const simulation: Simulation<Datum, LinkDatum> = forceSimulation<Datum, LinkDatum>(data)
    .force('link', linkForce)
    .force('charge', charge)
    .force('x', pullX)
    .force('y', pullY)
    .force('collide', collide)
    .stop();

  return {
    tick(count = 1) {
      simulation.tick(count);
    },
    positions() {
      const out = new Float32Array(data.length * 2);
      data.forEach((node, index) => {
        out[index * 2] = node.x ?? 0;
        out[index * 2 + 1] = node.y ?? 0;
      });
      return out;
    },
    order: () => data.map((node) => node.id),
    alpha: () => simulation.alpha(),
    settled: () => dragging.size === 0 && simulation.alpha() < simulation.alphaMin(),
    setForces(next) {
      applyForces(next);
    },
    drag(id, x, y) {
      const node = byId.get(id);
      if (!node) return;
      node.fx = x;
      node.fy = y;
      dragging.add(id);
      simulation.alphaTarget(DRAG_ALPHA);
      if (simulation.alpha() < DRAG_ALPHA) simulation.alpha(DRAG_ALPHA);
    },
    release(id) {
      const node = byId.get(id);
      if (node) {
        node.fx = null;
        node.fy = null;
      }
      dragging.delete(id);
      if (dragging.size === 0) simulation.alphaTarget(0);
    },
    place(id, x, y) {
      const node = byId.get(id);
      if (!node) return;
      node.x = x;
      node.y = y;
      node.vx = 0;
      node.vy = 0;
    },
    update(nextNodes, nextLinks) {
      data = nextNodes.map((node) => {
        const known = byId.get(node.id);
        if (!known) return { ...node };
        known.r = node.r;
        return known;
      });
      byId = new Map(data.map((node) => [node.id, node]));
      for (const id of dragging) if (!byId.has(id)) dragging.delete(id);
      if (dragging.size === 0) simulation.alphaTarget(0);
      simulation.nodes(data);
      linkForce.links(liveLinks(nextLinks));
    },
    reheat(alpha) {
      if (simulation.alpha() < alpha) simulation.alpha(alpha);
    },
  };
}

// ---- Host: the message protocol shared by the worker and the inline fallback ------------------------

export type SimRequest =
  | {
      type: 'init';
      /** Chosen by the sender and echoed in every reply about this node list. */
      generation: number;
      nodes: SimNode[];
      links: SimLink[];
      forces: SimForces;
      /** `false`: compute the layout at once and report it a single time. */
      animate: boolean;
    }
  | { type: 'update'; generation: number; nodes: SimNode[]; links: SimLink[] }
  | { type: 'forces'; forces: SimForces }
  | { type: 'animate'; animate: boolean }
  | { type: 'drag'; id: string; x: number; y: number }
  | { type: 'release'; id: string }
  | { type: 'place'; id: string; x: number; y: number }
  | { type: 'stop' };

export interface SimReply {
  /** The `generation` of the node list these positions belong to; replies for an older list are dropped. */
  generation: number;
  positions: Float32Array;
  /** The simulation's temperature: 1 right after a start, close to 0 when it has come to rest. */
  alpha: number;
  settled: boolean;
}

/** Milliseconds between ticks of an animated layout (~60 per second). */
export const TICK_MS = 16;

export interface SimulationHost {
  handle(request: SimRequest): void;
}

/**
 * Runs a simulation in response to messages. `post` delivers a reply; `schedule` / `cancel` are
 * `setTimeout` / `clearTimeout` (injected so tests can step the loop by hand).
 */
export function createSimulationHost(
  post: (reply: SimReply) => void,
  schedule: (callback: () => void, ms: number) => unknown = (callback, ms) =>
    setTimeout(callback, ms),
  cancel: (handle: unknown) => void = (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
): SimulationHost {
  let simulation: GraphSimulation | null = null;
  let animate = true;
  let generation = 0;
  let timer: unknown = null;

  const report = (): void => {
    if (!simulation) return;
    post({
      generation,
      positions: simulation.positions(),
      alpha: simulation.alpha(),
      settled: simulation.settled(),
    });
  };

  const step = (): void => {
    timer = null;
    if (!simulation) return;
    simulation.tick();
    report();
    if (!simulation.settled()) timer = schedule(step, TICK_MS);
  };

  /** Animated: (re)starts the loop. Static: runs the whole layout now and reports once. */
  const run = (): void => {
    if (!simulation) return;
    if (animate) {
      if (timer === null && !simulation.settled()) timer = schedule(step, TICK_MS);
      return;
    }
    if (!simulation.settled()) simulation.tick(STATIC_TICKS);
    report();
  };

  const halt = (): void => {
    if (timer !== null) cancel(timer);
    timer = null;
  };

  return {
    handle(request) {
      switch (request.type) {
        case 'init':
          halt();
          animate = request.animate;
          generation = request.generation;
          simulation = createSimulation(request.nodes, request.links, request.forces);
          run();
          break;
        case 'update':
          if (!simulation) break;
          generation = request.generation;
          simulation.update(request.nodes, request.links);
          simulation.reheat(REHEAT_UPDATE);
          run();
          break;
        case 'forces':
          if (!simulation) break;
          simulation.setForces(request.forces);
          simulation.reheat(REHEAT_FORCES);
          run();
          break;
        case 'animate':
          animate = request.animate;
          if (!animate) halt();
          run();
          break;
        case 'drag':
          if (!simulation) break;
          // Without animation a drag moves only the node itself.
          if (animate) simulation.drag(request.id, request.x, request.y);
          else simulation.place(request.id, request.x, request.y);
          if (animate) run();
          break;
        case 'release':
          if (!simulation) break;
          simulation.release(request.id);
          if (animate) run();
          break;
        case 'place':
          simulation?.place(request.id, request.x, request.y);
          break;
        case 'stop':
          halt();
          simulation = null;
          break;
      }
    },
  };
}
