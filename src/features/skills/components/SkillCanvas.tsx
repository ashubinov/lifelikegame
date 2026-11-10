import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '@/ui/skills.css';
import { CheckSquare, ListTree, Pencil, Plus, Sparkles, StickyNote, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { NODE_HEIGHT, NODE_WIDTH, tierLayout, type Point } from '@/domain/skills/layout';
import type { SkillStatus } from '@/domain/skills/state';
import { aiEntries } from '../../ai/entries';
import { useNotesUi } from '../../notes/store';
import { useSetting } from '../../settings/hooks';
import { skillActions } from '../actions';
import { layoutSkills } from '../layout';
import type { TreeView } from '../load';
import { useSkillsUi } from '../store';
import { NodeContextMenu, type ContextMenuItem } from './NodeContextMenu';
import { PrereqEdge, type PrereqFlowEdge } from './PrereqEdge';
import { SkillNode, type SkillFlowNode } from './SkillNode';

const nodeTypes = { skill: SkillNode };
const edgeTypes = { prereq: PrereqEdge };
const FIT = { padding: 0.2, maxZoom: 1, duration: 250 } as const;

interface CanvasProps {
  view: TreeView;
  statuses: ReadonlyMap<string, SkillStatus>;
}

/** The tree canvas (docs/features/skill-tree.md "Tree canvas"). */
export function SkillCanvas(props: CanvasProps): ReactElement {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({ view, statuses }: CanvasProps): ReactElement {
  const { t } = useTranslation('skills');
  const flow = useReactFlow();
  const direction = useSetting('skills.direction');
  const showMinimap = useSetting('skills.show_minimap');
  const editMode = useSkillsUi((state) => state.editMode);
  const selectedId = useSkillsUi((state) => state.selectedSkillId);
  const pulses = useSkillsUi((state) => state.pulses);
  const select = useSkillsUi((state) => state.select);
  const openSkillForm = useSkillsUi((state) => state.openSkillForm);
  const openPrerequisite = useSkillsUi((state) => state.openPrerequisiteDialog);
  const openTaskDialog = useSkillsUi((state) => state.openTaskDialog);
  const [menu, setMenu] = useState<{ x: number; y: number; skillId: string } | null>(null);

  const { tree, skills, edges } = view;

  // ---- Automatic layout (elk), with the pure tier layout as the first frame and the fallback ----
  const signature = useMemo(
    () =>
      JSON.stringify([
        skills.map((skill) => skill.id),
        edges.map((edge) => [edge.fromSkillId, edge.toSkillId]),
        direction,
      ]),
    [skills, edges, direction],
  );
  const fallback = useMemo(() => tierLayout(skills, edges, direction), [skills, edges, direction]);
  const [auto, setAuto] = useState<{ signature: string; points: Map<string, Point> } | null>(null);
  const fittedFor = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void layoutSkills(skills, edges, direction).then((points) => {
      if (cancelled) return;
      setAuto({ signature, points });
      // The first real layout of a tree (or a direction switch) re-fits the view once.
      const key = `${tree.id}:${direction}`;
      if (fittedFor.current !== key) {
        fittedFor.current = key;
        requestAnimationFrame(() => {
          void flow.fitView(FIT);
        });
      }
    });
    return () => {
      cancelled = true;
    };
    // `signature` captures the structure; statuses never change the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, tree.id]);

  const unmetNames = useCallback(
    (skillId: string): string[] => {
      const names = new Map(skills.map((skill) => [skill.id, skill.name]));
      return (statuses.get(skillId)?.unmet ?? []).map((u) => {
        const name = names.get(u.fromSkillId) ?? '?';
        return u.requiredLevel > 1
          ? `${name} (${t('edge.level', { level: u.requiredLevel })})`
          : name;
      });
    },
    [skills, statuses, t],
  );

  const builtNodes = useMemo<SkillFlowNode[]>(
    () =>
      skills.flatMap((skill) => {
        const status = statuses.get(skill.id);
        if (!status) return [];
        const manual =
          skill.posX !== null && skill.posY !== null ? { x: skill.posX, y: skill.posY } : null;
        const position = manual ??
          (auto?.signature === signature ? auto.points.get(skill.id) : undefined) ??
          fallback.get(skill.id) ?? { x: 0, y: 0 };
        return [
          {
            id: skill.id,
            type: 'skill' as const,
            position,
            width: NODE_WIDTH,
            height: NODE_HEIGHT,
            draggable: editMode,
            selected: skill.id === selectedId,
            data: {
              skill,
              status,
              unmetNames: status.state === 'locked' ? unmetNames(skill.id) : [],
              direction,
              pulseAt: pulses.get(skill.id),
            },
          },
        ];
      }),
    [
      skills,
      statuses,
      auto,
      signature,
      fallback,
      editMode,
      selectedId,
      direction,
      pulses,
      unmetNames,
    ],
  );

  // The canvas owns the positions while a node is dragged; fresh data replaces them afterwards.
  const [nodes, setNodes] = useState(builtNodes);
  const [syncedFrom, setSyncedFrom] = useState(builtNodes);
  if (syncedFrom !== builtNodes) {
    setSyncedFrom(builtNodes);
    setNodes(builtNodes);
  }
  const onNodesChange = useCallback((changes: NodeChange<SkillFlowNode>[]) => {
    setNodes((current) =>
      applyNodeChanges(
        changes.filter((change) => change.type === 'position' || change.type === 'dimensions'),
        current,
      ),
    );
  }, []);

  const flowEdges = useMemo<PrereqFlowEdge[]>(
    () =>
      edges.map((edge) => ({
        id: edge.id,
        source: edge.fromSkillId,
        target: edge.toSkillId,
        type: 'prereq' as const,
        data: {
          requiredLevel: edge.requiredLevel,
          satisfied: (statuses.get(edge.fromSkillId)?.effectiveLevel ?? 0) >= edge.requiredLevel,
        },
      })),
    [edges, statuses],
  );

  const onConnect = useCallback((connection: Connection) => {
    void skillActions.addEdge(connection.source, connection.target);
  }, []);

  const isValidConnection = useCallback(
    (connection: { source: string; target: string }) =>
      connection.source !== connection.target &&
      !edges.some(
        (edge) => edge.fromSkillId === connection.source && edge.toSkillId === connection.target,
      ),
    [edges],
  );

  const menuSkill = menu ? skills.find((skill) => skill.id === menu.skillId) : undefined;
  const menuItems: ContextMenuItem[] = menuSkill
    ? [
        {
          key: 'child',
          label: t('menu.add_child'),
          icon: <Plus size={14} strokeWidth={1.75} />,
          onSelect: () => {
            openSkillForm({ mode: 'create', treeId: tree.id, parentSkillId: menuSkill.id });
          },
        },
        {
          key: 'prerequisite',
          label: t('menu.add_prerequisite'),
          icon: <ListTree size={14} strokeWidth={1.75} />,
          onSelect: () => {
            openPrerequisite(menuSkill.id);
          },
        },
        {
          key: 'task',
          label: t('menu.create_task'),
          icon: <CheckSquare size={14} strokeWidth={1.75} />,
          onSelect: () => {
            openTaskDialog(menuSkill.id);
          },
        },
        {
          key: 'edit',
          label: t('menu.edit'),
          icon: <Pencil size={14} strokeWidth={1.75} />,
          onSelect: () => {
            openSkillForm({ mode: 'edit', skillId: menuSkill.id });
          },
        },
        {
          key: 'note',
          label: t('menu.open_note'),
          icon: <StickyNote size={14} strokeWidth={1.75} />,
          disabled: !menuSkill.notePath,
          hint: menuSkill.notePath ? undefined : t('menu.no_note'),
          onSelect: () => {
            if (menuSkill.notePath) useNotesUi.getState().requestOpen(menuSkill.notePath);
          },
        },
        {
          key: 'ai',
          label: t('menu.ai_next'),
          icon: <Sparkles size={14} strokeWidth={1.75} />,
          onSelect: () => {
            void aiEntries.suggestNextSkills({ id: tree.id, name: tree.name });
          },
        },
        {
          key: 'delete',
          label: t('menu.delete'),
          icon: <Trash2 size={14} strokeWidth={1.75} />,
          tone: 'danger',
          onSelect: () => {
            if (useSkillsUi.getState().selectedSkillId === menuSkill.id) select(null);
            void skillActions.deleteSkill(menuSkill.id);
          },
        },
      ]
    : [];

  return (
    <div
      className="lg-skills relative h-full min-h-80 w-full overflow-hidden rounded-xl border border-border bg-bg-sunken"
      data-edit={editMode}
    >
      <ReactFlow
        key={tree.id}
        nodes={nodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        fitView
        fitViewOptions={FIT}
        minZoom={0.2}
        maxZoom={1.75}
        nodesDraggable={editMode}
        nodesConnectable={editMode}
        deleteKeyCode={editMode ? ['Backspace', 'Delete'] : null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        zoomOnDoubleClick={false}
        isValidConnection={isValidConnection}
        onConnect={onConnect}
        onNodeClick={(_, node) => {
          select(node.id);
        }}
        onNodeDoubleClick={(_, node) => {
          openSkillForm({ mode: 'edit', skillId: node.id });
        }}
        onPaneClick={() => {
          select(null);
          setMenu(null);
        }}
        onNodeContextMenu={(event, node) => {
          event.preventDefault();
          select(node.id);
          setMenu({ x: event.clientX, y: event.clientY, skillId: node.id });
        }}
        onNodeDragStop={(_, __, dragged) => {
          void skillActions.moveSkills(
            dragged.map((node) => ({ id: node.id, x: node.position.x, y: node.position.y })),
          );
        }}
        onEdgesDelete={(deleted) => {
          for (const edge of deleted) void skillActions.removeEdge(edge.id);
        }}
        onNodesDelete={(deleted) => {
          for (const node of deleted) void skillActions.deleteSkill(node.id);
          select(null);
        }}
        aria-label={t('canvas.aria', { name: tree.name })}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <Controls showInteractive={false} position="bottom-left" />
        {showMinimap ? (
          <MiniMap pannable zoomable position="bottom-right" ariaLabel={t('canvas.minimap')} />
        ) : null}
      </ReactFlow>

      {skills.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="max-w-xs text-center text-[13px] text-text-muted">{t('canvas.empty')}</p>
        </div>
      ) : null}

      {menu && menuSkill ? (
        <NodeContextMenu
          x={menu.x}
          y={menu.y}
          label={menuSkill.name}
          items={menuItems}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
    </div>
  );
}
