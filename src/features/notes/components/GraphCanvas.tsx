import { createNodeBorderProgram } from '@sigma/node-border';
import Graph from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import FA2Layout from 'graphology-layout-forceatlas2/worker';
import Sigma from 'sigma';
import { NodeCircleProgram } from 'sigma/rendering';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { nodeSize, type GraphData, type GraphNode } from '@/domain/notes/graph';
import { cn } from '@/lib/cn';

export interface GraphPalette {
  edge: string;
  label: string;
  bg: string;
  dim: string;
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
  className?: string;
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

/** How long the live layout runs before it is stopped (the "N iterations" of the spec). */
const LAYOUT_MS = 3500;
const SYNC_ITERATIONS = 160;
/** After a node is dropped the neighbours keep settling for this many frames (~1.5 s). */
const SETTLE_FRAMES = 90;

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

/** The sigma.js view of a `GraphData`: layout in a worker, hover highlight, drag-to-pin. */
export function GraphCanvas(props: Props): ReactElement {
  const { data, forces, highlight, selectedId, centerId, ariaLabel, className } = props;
  const container = useRef<HTMLDivElement>(null);
  const sigma = useRef<Sigma | null>(null);
  const graph = useRef<Graph | null>(null);
  const layout = useRef<FA2Layout | null>(null);
  const layoutTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const hover = useRef<string | null>(null);
  /** The user moved a node: do not re-fit the camera on its own any more. */
  const touched = useRef(false);
  const live = useRef(props);
  live.current = props;
  const byId = useRef(new Map<string, GraphNode>());
  // Without WebGL (tests, a broken driver) the page shows a plain summary instead.
  const [failed] = useState(() => !webglAvailable());

  // The renderer is created once per mount.
  useEffect(() => {
    if (!container.current) return undefined;
    const g = new Graph({ type: 'undirected', multi: false });
    graph.current = g;
    if (failed) return undefined;
    let renderer: Sigma;
    try {
      renderer = new Sigma(g, container.current, {
        nodeProgramClasses: { circle: NodeCircleProgram, ring: RING },
        defaultNodeType: 'circle',
        labelFont: 'Inter, sans-serif',
        labelSize: 12,
        labelColor: { color: live.current.palette.label },
        labelRenderedSizeThreshold: live.current.forces.labelThreshold,
        minCameraRatio: 0.05,
        maxCameraRatio: 20,
        zIndex: true,
        nodeReducer: (node, attrs) => {
          const out = { ...attrs };
          const lit = live.current.highlight;
          const hovered = hover.current;
          const dimmed =
            (lit !== null && !lit.has(node)) ||
            (hovered !== null &&
              hovered !== node &&
              !g.hasEdge(hovered, node) &&
              !g.hasEdge(node, hovered));
          if (dimmed) {
            out.color = live.current.palette.dim;
            out.borderColor = live.current.palette.dim;
            out.label = '';
            out.zIndex = 0;
          } else if (hovered === node || lit?.has(node) || live.current.selectedId === node) {
            out.zIndex = 2;
            out.forceLabel = true;
          }
          return out;
        },
        edgeReducer: (edge, attrs) => {
          const out = { ...attrs };
          const hovered = hover.current;
          // Edges of other nodes are dimmed, not hidden: hiding makes them flicker.
          if (hovered !== null && !g.hasExtremity(edge, hovered))
            out.color = live.current.palette.dim;
          const lit = live.current.highlight;
          if (lit !== null && !(lit.has(g.source(edge)) && lit.has(g.target(edge))))
            out.color = live.current.palette.dim;
          return out;
        },
      });
    } catch {
      return undefined;
    }
    sigma.current = renderer;

    // While a node is dragged the highlight stays on it: the pointer may briefly leave it.
    let dragged: string | null = null;
    renderer.on('enterNode', ({ node }) => {
      if (dragged) return;
      hover.current = node;
      renderer.refresh({ skipIndexation: true });
    });
    renderer.on('leaveNode', () => {
      if (dragged) return;
      hover.current = null;
      renderer.refresh({ skipIndexation: true });
    });
    renderer.on('clickNode', ({ node, event }) => {
      const found = byId.current.get(node);
      if (found) live.current.onSelect?.(found, { x: event.x, y: event.y });
    });
    renderer.on('clickStage', () => {
      live.current.onSelect?.(null, { x: 0, y: 0 });
    });
    renderer.on('doubleClickNode', (payload) => {
      payload.preventSigmaDefault();
      const node = payload.node;
      const found = byId.current.get(node);
      if (found) live.current.onOpen?.(found);
    });

    // Dragging a node (like Obsidian): the node follows the pointer while the rest of the graph is
    // pulled along by a gentle live simulation, and keeps settling for a moment after the drop.
    // The camera stays where it is, so nothing "flies away".
    let settle = 0;
    let frame = 0;
    let dragSettings: ReturnType<typeof forceAtlas2.inferSettings> | null = null;
    const tick = (): void => {
      frame = 0;
      if (dragged === null && settle <= 0) return;
      const f = live.current.forces;
      const cooling = dragged !== null ? 1 : settle / SETTLE_FRAMES;
      dragSettings ??= forceAtlas2.inferSettings(g);
      forceAtlas2.assign(g, {
        iterations: 1,
        settings: {
          ...dragSettings,
          scalingRatio: f.repulsion,
          // Strong gravity keeps the cloud together; a high slow-down keeps every step small.
          gravity: Math.max(f.gravity, 1),
          strongGravityMode: true,
          edgeWeightInfluence: 1,
          slowDown: 6 + (1 - cooling) * 24,
          barnesHutOptimize: g.order > 200,
        },
      });
      if (dragged === null) settle -= 1;
      frame = requestAnimationFrame(tick);
    };
    const kick = (): void => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    renderer.on('downNode', ({ node }) => {
      // The background layout would fight the pointer: stop it.
      clearTimeout(layoutTimer.current);
      layout.current?.kill();
      layout.current = null;
      dragged = node;
      touched.current = true;
      dragSettings = null;
      hover.current = node;
      // Freeze the view so the camera does not re-fit while the nodes move.
      renderer.setCustomBBox(renderer.getBBox());
      g.setNodeAttribute(node, 'highlighted', true);
      g.setNodeAttribute(node, 'fixed', true);
      kick();
    });
    renderer.getMouseCaptor().on('mousemovebody', (event) => {
      if (!dragged) return;
      const pos = renderer.viewportToGraph(event);
      g.setNodeAttribute(dragged, 'x', pos.x);
      g.setNodeAttribute(dragged, 'y', pos.y);
      event.preventSigmaDefault();
      event.original.preventDefault();
      event.original.stopPropagation();
    });
    const release = (): void => {
      if (!dragged) return;
      g.removeNodeAttribute(dragged, 'highlighted');
      g.removeNodeAttribute(dragged, 'fixed');
      dragged = null;
      hover.current = null;
      settle = SETTLE_FRAMES;
      renderer.refresh({ skipIndexation: true });
      kick();
    };
    renderer.getMouseCaptor().on('mouseup', release);
    renderer.getMouseCaptor().on('mouseleave', release);

    return () => {
      settle = 0;
      dragged = null;
      cancelAnimationFrame(frame);
      clearTimeout(layoutTimer.current);
      layout.current?.kill();
      layout.current = null;
      renderer.kill();
      sigma.current = null;
      graph.current = null;
    };
  }, [failed]);

  // New data: rebuild the graph, keeping the positions nodes already had.
  useEffect(() => {
    const g = graph.current;
    const renderer = sigma.current;
    if (!g || !renderer) return;
    layout.current?.kill();
    layout.current = null;
    clearTimeout(layoutTimer.current);
    g.forEachNode((id) => {
      positions.current.set(id, {
        x: g.getNodeAttribute(id, 'x') as number,
        y: g.getNodeAttribute(id, 'y') as number,
      });
    });
    g.clear();
    touched.current = false;
    renderer.setCustomBBox(null);
    byId.current = new Map(data.nodes.map((n) => [n.id, n]));
    const spread = Math.sqrt(Math.max(1, data.nodes.length)) * 12;
    data.nodes.forEach((node, index) => {
      const known = positions.current.get(node.id);
      const angle = (index / Math.max(1, data.nodes.length)) * Math.PI * 2;
      const radius = node.id === live.current.centerId ? 0 : spread * (0.4 + Math.random() * 0.6);
      const seed = known ?? { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      g.addNode(node.id, nodeAttributes(node, live.current, seed));
    });
    for (const edge of data.edges) {
      if (
        g.hasNode(edge.source) &&
        g.hasNode(edge.target) &&
        !g.hasEdge(edge.source, edge.target)
      ) {
        g.addEdgeWithKey(edge.id, edge.source, edge.target, {
          size: 1,
          color: live.current.palette.edge,
          weight: 1,
        });
      }
    }
    runLayout();
    renderer.refresh();
  }, [data]);

  function runLayout(): void {
    const g = graph.current;
    if (!g || g.order === 0) return;
    layout.current?.kill();
    layout.current = null;
    clearTimeout(layoutTimer.current);
    const f = live.current.forces;
    g.forEachEdge((edge) => {
      g.setEdgeAttribute(edge, 'weight', 10 / Math.max(1, f.linkDistance));
    });
    const settings = {
      ...forceAtlas2.inferSettings(g),
      scalingRatio: f.repulsion,
      gravity: f.gravity,
      edgeWeightInfluence: 1,
      slowDown: 2,
    };
    if (f.animate) {
      const worker = new FA2Layout(g, { settings });
      layout.current = worker;
      worker.start();
      layoutTimer.current = setTimeout(() => {
        worker.stop();
        if (!touched.current) void sigma.current?.getCamera().animatedReset({ duration: 400 });
      }, LAYOUT_MS);
    } else {
      forceAtlas2.assign(g, {
        iterations: g.order > 1500 ? SYNC_ITERATIONS / 2 : SYNC_ITERATIONS,
        settings,
      });
      sigma.current?.refresh();
      void sigma.current?.getCamera().animatedReset({ duration: 0 });
    }
  }

  // Forces changed: lay the graph out again.
  useEffect(() => {
    runLayout();
  }, [forces.repulsion, forces.gravity, forces.linkDistance, forces.animate]);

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
    <div ref={container} role="img" aria-label={ariaLabel} className={cn('size-full', className)} />
  );
}
