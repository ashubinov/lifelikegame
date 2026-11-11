import { createNodeBorderProgram } from '@sigma/node-border';
import Graph from 'graphology';
import { Maximize2 } from 'lucide-react';
import Sigma from 'sigma';
import { NodeCircleProgram } from 'sigma/rendering';
import type { Settings } from 'sigma/settings';
import type { NodeDisplayData, PartialButFor } from 'sigma/types';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  clipLabel,
  fadeLevel,
  HIGHLIGHT_FADE_MS,
  labelOpacity,
  nodeSize,
  seedPositions,
  stepToward,
  type GraphData,
  type GraphNode,
  type GraphPoint,
} from '@/domain/notes/graph';
import { isHexColor, mixHex } from '@/domain/theme/color';
import { cn } from '@/lib/cn';
import type { SimForces, SimLink, SimNode, SimReply } from '../graph/simulation';
import { createSimulationClient, type SimulationClient } from '../graph/simulationClient';

export interface GraphPalette {
  edge: string;
  label: string;
  /** Label of the hovered node. */
  text: string;
  /** The hovered node, its edges, and the ring of the selected node. */
  accent: string;
  /** The surface under the graph: dimmed nodes and edges fade towards it. */
  bg: string;
  /** Changes whenever the theme does, so a redraw picks up the new colours. */
  themeKey: string;
}

export interface GraphForces {
  repulsion: number;
  gravity: number;
  linkDistance: number;
  nodeSize: number;
  labelThreshold: number;
  animate: boolean;
}

interface Props {
  data: GraphData;
  colorOf: (node: GraphNode) => string;
  palette: GraphPalette;
  forces: GraphForces;
  /** Search matches: everything else is dimmed. `null` = no search. */
  highlight: ReadonlySet<string> | null;
  selectedId?: string | null;
  /** Node drawn larger and kept near the middle (the local graph's centre). */
  centerId?: string | null;
  onSelect?: (node: GraphNode | null, at: { x: number; y: number }) => void;
  onOpen?: (node: GraphNode) => void;
  ariaLabel: string;
  /** Label of the "fit the graph to the view" button; without it the button is not shown. */
  fitLabel?: string;
  className?: string;
}

/** The part of the graph sigma maps onto the view (its "custom bounding box"). */
interface Frame {
  x: [number, number];
  y: [number, number];
}

function lerpFrame(from: Frame, to: Frame, t: number): Frame {
  const mix = (a: number, b: number): number => a + (b - a) * t;
  return {
    x: [mix(from.x[0], to.x[0]), mix(from.x[1], to.x[1])],
    y: [mix(from.y[0], to.y[0]), mix(from.y[1], to.y[1])],
  };
}

function unionFrame(a: Frame, b: Frame): Frame {
  return {
    x: [Math.min(a.x[0], b.x[0]), Math.max(a.x[1], b.x[1])],
    y: [Math.min(a.y[0], b.y[0]), Math.max(a.y[1], b.y[1])],
  };
}

/** The box around every node, never thinner than `FRAME_MIN_SPAN`. */
function extentOf(g: Graph): Frame | null {
  if (g.order === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  g.forEachNode((_id, attrs) => {
    const x = Number(attrs.x);
    const y = Number(attrs.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  });
  if (minX > maxX) return null;
  const padX = Math.max(0, FRAME_MIN_SPAN - (maxX - minX)) / 2;
  const padY = Math.max(0, FRAME_MIN_SPAN - (maxY - minY)) / 2;
  return { x: [minX - padX, maxX + padX], y: [minY - padY, maxY + padY] };
}

const forcesOf = (f: GraphForces): SimForces => ({
  repulsion: f.repulsion,
  gravity: f.gravity,
  linkDistance: f.linkDistance,
});

/** The layout moves only when the user wants animation and the app is not in "reduce motion". */
function animationWanted(f: GraphForces): boolean {
  return f.animate && (document.documentElement.dataset.motion ?? 'full') === 'full';
}

const RING = createNodeBorderProgram({
  borders: [
    { size: { value: 0.22 }, color: { attribute: 'borderColor' } },
    { size: { fill: true }, color: { attribute: 'color' } },
  ],
});

function webglAvailable(): boolean {
  if (
    typeof WebGL2RenderingContext === 'undefined' &&
    typeof WebGLRenderingContext === 'undefined'
  ) {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** A frame is never thinner than this (graph units), so a single node is not blown up. */
const FRAME_MIN_SPAN = 120;
/** While the first layout runs, the frame closes this share of the gap to the graph each tick. */
const FRAME_FOLLOW = 0.12;
/** Above this temperature the graph is still bursting outwards: the frame only grows. */
const FRAME_GROW_ONLY_ALPHA = 0.3;
/** Duration of the glide when the frame is fitted (after the layout came to rest, or on request). */
const FRAME_GLIDE_MS = 400;
/** A press on a node becomes a drag once the pointer has moved this far (px); less is a click. */
const DRAG_THRESHOLD_PX = 4;
/** The app's UI font (`--font-sans`); the canvas cannot read the CSS variable itself. */
const LABEL_FONT = "'Inter Variable', ui-sans-serif, system-ui, 'Segoe UI', sans-serif";
const LABEL_GAP = 3;
const HOVER_RING_GAP = 3;
/** How far a dimmed node / edge is faded into the background (1 = invisible). */
const NODE_DIM = 0.85;
const EDGE_DIM = 0.8;
/** Hovered, selected and found nodes are drawn a little larger. */
const EMPHASIS_SCALE = 1.15;

const fadeCache = new Map<string, string>();
/**
 * `color` faded into `background`. Colours that are not plain hex (a user theme may use `rgba()`)
 * are returned as they are.
 */
function fade(color: string, background: string, amount: number): string {
  if (!isHexColor(color) || !isHexColor(background)) return color;
  const key = `${color}|${background}|${String(amount)}`;
  let mixed = fadeCache.get(key);
  if (mixed === undefined) {
    if (fadeCache.size > 2000) fadeCache.clear();
    mixed = mixHex(color, background, amount);
    fadeCache.set(key, mixed);
  }
  return mixed;
}

type LabelData = PartialButFor<NodeDisplayData, 'x' | 'y' | 'size' | 'label' | 'color'>;

/**
 * A label centred under its node, with an outline in the background colour so it stays readable
 * on top of edges without a box behind it.
 */
function drawLabelBelow(
  context: CanvasRenderingContext2D,
  data: LabelData,
  settings: Settings,
  colors: { text: string; outline: string },
  opacity: number,
): void {
  if (!data.label || opacity <= 0) return;
  const size = settings.labelSize;
  context.save();
  context.globalAlpha = opacity;
  context.font = `${settings.labelWeight} ${String(size)}px ${settings.labelFont}`;
  context.textAlign = 'center';
  context.textBaseline = 'top';
  context.lineJoin = 'round';
  context.lineWidth = 3;
  context.strokeStyle = colors.outline;
  context.fillStyle = colors.text;
  const text = clipLabel(data.label);
  const y = data.y + data.size + LABEL_GAP;
  context.strokeText(text, data.x, y);
  context.fillText(text, data.x, y);
  context.restore();
}

function nodeAttributes(
  node: GraphNode,
  props: Pick<Props, 'colorOf' | 'palette' | 'forces' | 'centerId'>,
  position: { x: number; y: number },
): Record<string, unknown> {
  const color = props.colorOf(node);
  const isGoal = node.type === 'goal';
  const scale = node.type === 'task' || node.type === 'tag' || node.type === 'attachment' ? 0.7 : 1;
  const base = nodeSize(node.degree, props.forces.nodeSize) * scale;
  return {
    label: node.label,
    size: node.id === props.centerId ? base * 1.5 : isGoal ? base * 1.25 : base,
    color: isGoal ? props.palette.bg : color,
    borderColor: color,
    type: isGoal ? 'ring' : 'circle',
    x: position.x,
    y: position.y,
    nodeId: node.id,
  };
}

/** What the renderer effect offers to the effects that feed it data. */
interface LayoutControls {
  client: SimulationClient;
  /** Call after the node list was sent: sets the frame up and decides whether it follows the layout. */
  beginPicture(isNew: boolean): void;
  /** Glides the frame (and the camera) back onto the whole graph. */
  fit(): void;
}

/**
 * The sigma.js view of a `GraphData`. The layout is one continuous force simulation in a worker
 * (`../graph/simulation.ts`): it positions the graph, follows a dragged node and reacts to the force
 * sliders, cooling down by itself in between.
 */
export function GraphCanvas(props: Props): ReactElement {
  const { data, forces, highlight, selectedId, centerId, ariaLabel, fitLabel, className } = props;
  const container = useRef<HTMLDivElement>(null);
  const sigma = useRef<Sigma | null>(null);
  const graph = useRef<Graph | null>(null);
  const controls = useRef<LayoutControls | null>(null);
  /** What the simulation was last told: replies about an older node list are ignored. */
  const sent = useRef({
    generation: 0,
    index: new Map<string, number>(),
    forcesKey: '',
    animate: true,
  });
  const hover = useRef<string | null>(null);
  /** The user zoomed, panned or dragged a node: the view is theirs, it is not re-fitted any more. */
  const touched = useRef(false);
  /** The centre node the camera was last fitted for. */
  const fittedCenter = useRef<string | null>(null);
  /** Starts the highlight transition (set by the renderer effect). */
  const refocus = useRef<(() => void) | null>(null);
  // The newest props, for the renderer's callbacks. Updated in the first effect of every commit,
  // i.e. before the effects below and before anything sigma draws.
  const live = useRef(props);
  useEffect(() => {
    live.current = props;
  });
  const byId = useRef(new Map<string, GraphNode>());
  // Without WebGL (tests, a broken driver) the page shows a plain summary instead.
  const [failed] = useState(() => !webglAvailable());

  // The renderer is created once per mount.
  useEffect(() => {
    if (!container.current) return undefined;
    const g = new Graph({ type: 'undirected', multi: false });
    graph.current = g;
    if (failed) return undefined;

    // Highlight transition: instead of switching colours in one frame, every node carries a fade
    // progress (0 = normal, 1 = dimmed) that moves towards its target over HIGHLIGHT_FADE_MS.
    const dim = new Map<string, number>();
    /** The same progress for "some node is hovered": it fades the edges between its neighbours. */
    let hoverDim = 0;
    /** The node hovered last; its edges go straight back to normal while the rest fades in. */
    let lastHover: string | null = null;
    const wantsDim = (node: string): boolean => {
      const lit = live.current.highlight;
      const hovered = hover.current;
      return (
        (lit !== null && !lit.has(node)) ||
        (hovered !== null &&
          hovered !== node &&
          g.hasNode(hovered) &&
          !g.hasEdge(hovered, node) &&
          !g.hasEdge(node, hovered))
      );
    };

    let renderer: Sigma;
    try {
      renderer = new Sigma(g, container.current, {
        nodeProgramClasses: { circle: NodeCircleProgram, ring: RING },
        defaultNodeType: 'circle',
        labelFont: LABEL_FONT,
        labelSize: 12,
        labelWeight: '500',
        labelColor: { color: live.current.palette.label },
        labelRenderedSizeThreshold: live.current.forces.labelThreshold,
        // Labels sit under the node and fade in with the zoom instead of popping.
        defaultDrawNodeLabel: (context, node, settings) => {
          const { palette, forces: f } = live.current;
          // A node that is fading out takes its label with it.
          const faded = (node as { fadeLevel?: number }).fadeLevel ?? 0;
          drawLabelBelow(
            context,
            node,
            settings,
            { text: palette.label, outline: palette.bg },
            (node.forceLabel ? 1 : labelOpacity(node.size, f.labelThreshold)) * (1 - faded),
          );
        },
        // Hover: a thin accent ring and the label, in theme colours (sigma's default is a white box).
        defaultDrawNodeHover: (context, node, settings) => {
          const { palette } = live.current;
          context.save();
          context.beginPath();
          context.arc(node.x, node.y, node.size + HOVER_RING_GAP, 0, Math.PI * 2);
          context.lineWidth = 2;
          context.strokeStyle = palette.accent;
          context.stroke();
          context.restore();
          drawLabelBelow(context, node, settings, { text: palette.text, outline: palette.bg }, 1);
        },
        minCameraRatio: 0.05,
        maxCameraRatio: 20,
        // Smaller, quicker zoom steps and a longer glide after panning.
        zoomingRatio: 1.3,
        zoomDuration: 150,
        inertiaDuration: 300,
        inertiaRatio: 3,
        zIndex: true,
        nodeReducer: (node, attrs) => {
          const out = { ...attrs };
          const { highlight: lit, palette, selectedId: selected } = live.current;
          const hovered = hover.current;
          const level = fadeLevel(dim.get(node) ?? 0);
          if (level > 0) {
            // Fade into the surface (not into a border colour): the node recedes, it does not
            // turn into a dark patch on top of the edges.
            out.color = fade(String(attrs.color), palette.bg, NODE_DIM * level);
            out.borderColor = fade(String(attrs.borderColor), palette.bg, NODE_DIM * level);
            out.fadeLevel = level;
            if (level >= 1) out.label = '';
            if (level > 0.5) out.zIndex = 0;
          }
          // A node on its way out gets no emphasis; one on its way back in already does.
          if (wantsDim(node)) return out;
          const size = Number(attrs.size);
          if (hovered === node) {
            // The hovered node takes the accent; a goal keeps its hollow centre.
            if (attrs.type !== 'ring') out.color = palette.accent;
            out.borderColor = palette.accent;
            out.size = size * EMPHASIS_SCALE;
            out.zIndex = 3;
            out.forceLabel = true;
          } else if (selected === node) {
            // The node whose preview is open: its own colour inside an accent ring.
            out.type = 'ring';
            // `borderColor` always holds the node's real colour (a goal's fill is the surface).
            out.color = String(attrs.borderColor);
            out.borderColor = palette.accent;
            out.size = size * EMPHASIS_SCALE;
            out.zIndex = 2;
            out.forceLabel = true;
          } else if (lit?.has(node)) {
            out.size = size * EMPHASIS_SCALE;
            out.zIndex = 2;
            out.forceLabel = true;
          }
          return out;
        },
        edgeReducer: (edge, attrs) => {
          const out = { ...attrs };
          const { palette, selectedId: selected } = live.current;
          const hovered = hover.current;
          const focus = hovered ?? selected ?? null;
          if (focus !== null && g.hasNode(focus) && g.hasExtremity(edge, focus)) {
            // The links of the node in focus are what the user is looking for.
            out.color = palette.accent;
            out.size = 1.5;
            out.zIndex = 1;
            return out;
          }
          // Other edges are faded, not hidden: hiding makes them flicker. An edge is as faded as
          // its more faded end; with a hovered node, so are the edges between its neighbours.
          const around = hovered ?? lastHover;
          const besideHover = around !== null && g.hasNode(around) && g.hasExtremity(edge, around);
          const level = fadeLevel(
            Math.max(
              dim.get(g.source(edge)) ?? 0,
              dim.get(g.target(edge)) ?? 0,
              besideHover ? 0 : hoverDim,
            ),
          );
          if (level > 0) {
            out.color = fade(String(attrs.color), palette.bg, EDGE_DIM * level);
            out.zIndex = 0;
          }
          return out;
        },
      });
    } catch {
      return undefined;
    }
    sigma.current = renderer;

    // One animation loop moves every fade towards its target and stops once they all arrived.
    let fadeFrame = 0;
    let fadeTime = 0;
    const stepFade = (now: number): void => {
      fadeFrame = 0;
      // With "reduce motion" (set on the root element by the ThemeProvider) the change is instant.
      const instant = (document.documentElement.dataset.motion ?? 'full') !== 'full';
      const delta = instant ? 1 : Math.max(0, now - fadeTime) / HIGHLIGHT_FADE_MS;
      fadeTime = now;
      let moving = false;
      const hoverTarget = hover.current === null ? 0 : 1;
      hoverDim = stepToward(hoverDim, hoverTarget, delta);
      if (hoverDim !== hoverTarget) moving = true;
      for (const id of dim.keys()) if (!g.hasNode(id)) dim.delete(id);
      g.forEachNode((node) => {
        const target = wantsDim(node) ? 1 : 0;
        const current = dim.get(node) ?? 0;
        if (current === target) return;
        const next = stepToward(current, target, delta);
        if (next === 0) dim.delete(node);
        else dim.set(node, next);
        if (next !== target) moving = true;
      });
      renderer.refresh({ skipIndexation: true });
      if (moving) fadeFrame = requestAnimationFrame(stepFade);
    };
    /** Call after anything that changes what is in focus (hover, search, selection). */
    const retarget = (): void => {
      if (fadeFrame !== 0) return;
      fadeTime = performance.now();
      fadeFrame = requestAnimationFrame(stepFade);
    };
    refocus.current = retarget;

    // While a node is dragged the highlight stays on it: the pointer may briefly leave it.
    let dragged: string | null = null;
    renderer.on('enterNode', ({ node }) => {
      if (dragged) return;
      hover.current = node;
      lastHover = node;
      retarget();
    });
    renderer.on('leaveNode', () => {
      if (dragged) return;
      hover.current = null;
      retarget();
    });
    // Sigma reports a click after every press it did not see as a camera drag — including the end
    // of a node drag. That click is swallowed.
    let suppressClick = false;
    let suppressTimer: ReturnType<typeof setTimeout> | undefined;
    const swallowClick = (): boolean => {
      if (!suppressClick) return false;
      suppressClick = false;
      clearTimeout(suppressTimer);
      return true;
    };
    renderer.on('clickNode', ({ node, event }) => {
      if (swallowClick()) return;
      const found = byId.current.get(node);
      if (found) live.current.onSelect?.(found, { x: event.x, y: event.y });
    });
    renderer.on('clickStage', () => {
      if (swallowClick()) return;
      live.current.onSelect?.(null, { x: 0, y: 0 });
    });
    renderer.on('doubleClickNode', (payload) => {
      payload.preventSigmaDefault();
      const node = payload.node;
      const found = byId.current.get(node);
      if (found) live.current.onOpen?.(found);
    });

    // ---- The frame: which part of the graph is in view ----------------------------------------
    // Sigma maps a bounding box onto the canvas. Left to itself it recomputes that box from the
    // nodes on every frame, so the picture "breathes" while the layout moves. Here the box is
    // ours: it follows the first layout smoothly, then stays put until the user asks for a fit.
    let frame: Frame | null = null;
    let following = false;
    let glide = 0;
    const setFrame = (next: Frame): void => {
      frame = next;
      renderer.setCustomBBox(next);
    };
    const glideTo = (target: Frame): void => {
      cancelAnimationFrame(glide);
      glide = 0;
      const from = frame;
      if (from === null || !animationWanted(live.current.forces)) {
        setFrame(target);
        return;
      }
      const started = performance.now();
      const step = (now: number): void => {
        const progress = Math.min(1, Math.max(0, now - started) / FRAME_GLIDE_MS);
        setFrame(lerpFrame(from, target, 1 - (1 - progress) ** 3));
        glide = progress < 1 ? requestAnimationFrame(step) : 0;
      };
      glide = requestAnimationFrame(step);
    };

    // ---- Positions from the simulation ----------------------------------------------------------
    // Replies can arrive faster than frames are painted: only the newest one is applied.
    let newest: SimReply | null = null;
    let applying = 0;
    const applyPositions = (): void => {
      applying = 0;
      const reply = newest;
      newest = null;
      if (reply?.generation !== sent.current.generation) return;
      const { index } = sent.current;
      const at = reply.positions;
      g.updateEachNodeAttributes(
        (id, attrs) => {
          const i = index.get(id);
          // The dragged node belongs to the pointer, not to the simulation.
          if (i === undefined || id === dragged) return attrs;
          const x = at[i * 2];
          const y = at[i * 2 + 1];
          if (x !== undefined && y !== undefined) {
            attrs.x = x;
            attrs.y = y;
          }
          return attrs;
        },
        { attributes: ['x', 'y'] },
      );
      if (!following) return;
      if (touched.current) {
        following = false;
        return;
      }
      const extent = extentOf(g);
      if (!extent) return;
      if (reply.settled) {
        following = false;
        glideTo(extent);
      } else if (glide === 0) {
        const current = frame ?? extent;
        const target = reply.alpha > FRAME_GROW_ONLY_ALPHA ? unionFrame(current, extent) : extent;
        setFrame(lerpFrame(current, target, FRAME_FOLLOW));
      }
    };
    const client = createSimulationClient((reply) => {
      newest = reply;
      if (applying === 0) applying = requestAnimationFrame(applyPositions);
    });
    controls.current = {
      client,
      beginPicture(isNew) {
        following = !touched.current;
        if (!isNew && frame !== null) return;
        cancelAnimationFrame(glide);
        glide = 0;
        // A fresh graph bursts out of its seed positions: start with a frame about as large as
        // the layout will be, so the first frames are not a zoom-out from a dot.
        const reach =
          Math.sqrt(Math.max(1, g.order)) * live.current.forces.linkDistance * 1.6 + FRAME_MIN_SPAN;
        const guess: Frame = { x: [-reach, reach], y: [-reach, reach] };
        const extent = extentOf(g);
        setFrame(extent ? unionFrame(extent, guess) : guess);
      },
      fit() {
        following = false;
        const extent = extentOf(g);
        if (extent) glideTo(extent);
        const camera = renderer.getCamera();
        if (animationWanted(live.current.forces)) {
          void camera.animatedReset({ duration: FRAME_GLIDE_MS });
        } else {
          camera.setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
        }
      },
    };

    // Dragging a node (like Obsidian): the node follows the pointer, the simulation is warmed up
    // and pulls the neighbours along; after the drop the layout relaxes back to rest. Nothing is
    // pinned, and the frame stays where it is, so nothing "flies away".
    // A press on a node is only a candidate: it becomes a drag once the pointer has really moved,
    // so a plain click neither stops the layout nor nudges the node.
    let pressed: { node: string; x: number; y: number } | null = null;
    /** Node position minus pointer position at the grab, so the node does not jump to the cursor. */
    let grab = { x: 0, y: 0 };
    const beginDrag = (node: string, at: { x: number; y: number }): void => {
      dragged = node;
      touched.current = true;
      hover.current = node;
      lastHover = node;
      retarget();
      const x = g.getNodeAttribute(node, 'x') as number;
      const y = g.getNodeAttribute(node, 'y') as number;
      const pointer = renderer.viewportToGraph(at);
      grab = { x: x - pointer.x, y: y - pointer.y };
      g.setNodeAttribute(node, 'highlighted', true);
      client.send({ type: 'drag', id: node, x, y });
    };
    renderer.on('downNode', ({ node, event }) => {
      pressed = { node, x: event.x, y: event.y };
    });
    renderer.getMouseCaptor().on('mousemovebody', (event) => {
      if (!dragged && pressed && g.hasNode(pressed.node)) {
        if (Math.hypot(event.x - pressed.x, event.y - pressed.y) >= DRAG_THRESHOLD_PX) {
          beginDrag(pressed.node, pressed);
        }
      }
      if (!dragged && !pressed) return;
      // Even before the press becomes a drag, the camera must not pan with it.
      event.preventSigmaDefault();
      event.original.preventDefault();
      event.original.stopPropagation();
      if (!dragged) return;
      const pos = renderer.viewportToGraph(event);
      const x = pos.x + grab.x;
      const y = pos.y + grab.y;
      g.mergeNodeAttributes(dragged, { x, y });
      client.send({ type: 'drag', id: dragged, x, y });
    });
    const release = (): void => {
      pressed = null;
      if (!dragged) return;
      if (g.hasNode(dragged)) g.removeNodeAttribute(dragged, 'highlighted');
      client.send({ type: 'release', id: dragged });
      dragged = null;
      hover.current = null;
      // The click that follows this mouse-up belongs to the drag, not to the node under it.
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => {
        suppressClick = false;
      }, 80);
      retarget();
    };
    renderer.getMouseCaptor().on('mouseup', release);
    renderer.getMouseCaptor().on('mouseleave', release);

    // Once the user has zoomed or panned, the camera is theirs: no automatic re-fit after that.
    const markTouched = (): void => {
      touched.current = true;
    };
    renderer.getMouseCaptor().on('wheel', markTouched);
    renderer.on('downStage', markTouched);
    renderer.getTouchCaptor().on('touchdown', markTouched);

    return () => {
      dragged = null;
      pressed = null;
      clearTimeout(suppressTimer);
      cancelAnimationFrame(glide);
      cancelAnimationFrame(applying);
      cancelAnimationFrame(fadeFrame);
      refocus.current = null;
      controls.current = null;
      client.dispose();
      renderer.kill();
      sigma.current = null;
      graph.current = null;
    };
  }, [failed]);

  // New data: change the graph in place. Nodes that stay keep their position, new ones grow out
  // of a neighbour, and the simulation is told about the new lists — nothing is rebuilt from scratch.
  useEffect(() => {
    const g = graph.current;
    const renderer = sigma.current;
    const layout = controls.current;
    if (!g || !renderer || !layout) return;

    // A filter or an edit keeps the view the user chose; a different centre (another note in the
    // local graph) or a graph that was empty is a new picture and is fitted again.
    const center = live.current.centerId ?? null;
    const wasEmpty = g.order === 0;
    const isNewPicture = wasEmpty || fittedCenter.current !== center;
    if (isNewPicture) touched.current = false;
    fittedCenter.current = center;

    byId.current = new Map(data.nodes.map((n) => [n.id, n]));
    const known = new Map<string, GraphPoint>();
    for (const id of g.nodes()) {
      if (byId.current.has(id)) {
        known.set(id, {
          x: g.getNodeAttribute(id, 'x') as number,
          y: g.getNodeAttribute(id, 'y') as number,
        });
      } else {
        g.dropNode(id); // its edges go with it
      }
    }
    const wanted = new Set(data.edges.map((edge) => edge.id));
    for (const edge of g.edges()) if (!wanted.has(edge)) g.dropEdge(edge);

    const seeds = seedPositions({ nodes: data.nodes, edges: data.edges, known, centerId: center });
    for (const node of data.nodes) {
      const seed = seeds.get(node.id);
      if (seed) {
        g.addNode(node.id, nodeAttributes(node, live.current, seed));
      } else {
        const { x: _x, y: _y, ...look } = nodeAttributes(node, live.current, { x: 0, y: 0 });
        g.mergeNodeAttributes(node.id, look);
      }
    }
    for (const edge of data.edges) {
      if (
        !g.hasEdge(edge.id) &&
        g.hasNode(edge.source) &&
        g.hasNode(edge.target) &&
        !g.hasEdge(edge.source, edge.target)
      ) {
        g.addEdgeWithKey(edge.id, edge.source, edge.target, {
          size: 1,
          color: live.current.palette.edge,
        });
      }
    }

    const generation = sent.current.generation + 1;
    sent.current.generation = generation;
    if (g.order === 0) {
      sent.current.index = new Map();
      layout.client.send({ type: 'stop' });
      renderer.refresh();
      return;
    }
    const ids = g.nodes();
    sent.current.index = new Map(ids.map((id, i) => [id, i]));
    const nodes: SimNode[] = ids.map((id) => ({
      id,
      x: g.getNodeAttribute(id, 'x') as number,
      y: g.getNodeAttribute(id, 'y') as number,
      r: g.getNodeAttribute(id, 'size') as number,
    }));
    const links: SimLink[] = g.mapEdges((_edge, _attrs, source, target) => ({ source, target }));
    if (wasEmpty) {
      const f = live.current.forces;
      const animate = animationWanted(f);
      sent.current.forcesKey = JSON.stringify(forcesOf(f));
      sent.current.animate = animate;
      layout.client.send({ type: 'init', generation, nodes, links, forces: forcesOf(f), animate });
    } else {
      layout.client.send({ type: 'update', generation, nodes, links });
    }
    layout.beginPicture(isNewPicture);
    renderer.refresh();
  }, [data]);

  // A force slider moved: the running simulation gets the new forces and warms up a little — the
  // graph rearranges under the hand instead of being laid out again from scratch.
  useEffect(() => {
    const next = forcesOf(live.current.forces);
    const key = JSON.stringify(next);
    if (!controls.current || sent.current.forcesKey === key) return;
    sent.current.forcesKey = key;
    controls.current.client.send({ type: 'forces', forces: next });
  }, [forces.repulsion, forces.gravity, forces.linkDistance]);

  useEffect(() => {
    const animate = animationWanted(live.current.forces);
    if (!controls.current || sent.current.animate === animate) return;
    sent.current.animate = animate;
    controls.current.client.send({ type: 'animate', animate });
  }, [forces.animate]);

  // Sizes, label threshold, colours and highlight only need a redraw.
  useEffect(() => {
    const g = graph.current;
    const renderer = sigma.current;
    if (!g || !renderer) return;
    renderer.setSetting('labelRenderedSizeThreshold', forces.labelThreshold);
    renderer.setSetting('labelColor', { color: props.palette.label });
    g.forEachNode((id) => {
      const node = byId.current.get(id);
      if (!node) return;
      const attrs = nodeAttributes(node, live.current, { x: 0, y: 0 });
      g.mergeNodeAttributes(id, {
        size: attrs.size,
        color: attrs.color,
        borderColor: attrs.borderColor,
        type: attrs.type,
      });
    });
    g.forEachEdge((edge) => {
      g.setEdgeAttribute(edge, 'color', props.palette.edge);
    });
    renderer.refresh();
    // The search or the selection may have changed: let the fades follow.
    refocus.current?.();
  }, [
    forces.nodeSize,
    forces.labelThreshold,
    props.palette,
    props.colorOf,
    centerId,
    highlight,
    selectedId,
  ]);

  if (failed) {
    return (
      <div
        className={cn('flex items-center justify-center text-[13px] text-text-muted', className)}
        role="img"
        aria-label={ariaLabel}
      >
        {data.nodes.length} · {data.edges.length}
      </div>
    );
  }
  return (
    <div className={cn('relative size-full', className)}>
      <div ref={container} role="img" aria-label={ariaLabel} className="size-full" />
      {fitLabel ? (
        <button
          type="button"
          aria-label={fitLabel}
          title={fitLabel}
          onClick={() => {
            controls.current?.fit();
          }}
          className="absolute right-3 bottom-3 rounded-md border border-border bg-bg-overlay/80 p-1.5 text-text-muted transition-colors hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Maximize2 size={14} />
        </button>
      ) : null}
    </div>
  );
}
