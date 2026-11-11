import { useNavigate } from '@tanstack/react-router';
import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  GRAPH_NODE_TYPES,
  localSubgraph,
  searchNodes,
  type GraphNode,
  type GraphNodeType,
} from '@/domain/notes/graph';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { setSetting, resetSetting } from '../../settings/actions';
import { useSetting } from '../../settings/hooks';
import { useGraphTheme } from '../graphTheme';
import { useGraphData } from '../hooks';
import { notesActions } from '../actions';
import { getVaultRuntime, useVaultStatus } from '../runtime';
import { useNotesUi } from '../store';
import { GraphCanvas } from './GraphCanvas';

function Group({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="border-b border-border px-3 py-3">
      <h3 className="mb-2 text-[11px] font-medium tracking-wider text-text-faint uppercase">
        {title}
      </h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}): ReactElement {
  return (
    <label className="flex items-center justify-between gap-3 text-[13px] text-text-muted">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function Slider({
  label,
  settingKey,
  min,
  max,
  step,
  onLive,
}: {
  label: string;
  settingKey:
    | 'graph.repulsion'
    | 'graph.gravity'
    | 'graph.link_distance'
    | 'graph.node_size'
    | 'graph.label_threshold';
  min: number;
  max: number;
  step: number;
  /** The value under the thumb while it is being dragged (`null` once it is let go). */
  onLive?: (value: number | null) => void;
}): ReactElement {
  const value = useSetting(settingKey);
  // While dragging the thumb the number (and, through `onLive`, the graph) follows the pointer;
  // the setting is saved on release.
  const [dragging, setDraggingState] = useState<number | null>(null);
  const setDragging = (next: number | null): void => {
    setDraggingState(next);
    onLive?.(next);
  };
  const draft = dragging ?? value;
  return (
    <label className="flex flex-col gap-1 text-[12px] text-text-muted">
      <span className="flex justify-between">
        {label}
        <span className="tabular text-text-faint">{draft}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(event) => {
          setDragging(Number(event.target.value));
        }}
        onPointerUp={() => {
          if (dragging !== null && dragging !== value) void setSetting(settingKey, dragging);
          setDragging(null);
        }}
        onKeyUp={() => {
          if (dragging !== null && dragging !== value) void setSetting(settingKey, dragging);
          setDragging(null);
        }}
        className="accent-(--accent)"
      />
    </label>
  );
}

interface Preview {
  node: GraphNode;
  x: number;
  y: number;
  snippet: string;
}

/** The Graph page (docs/features/notes-and-graph.md "Graph page"). */
export function GraphPage(): ReactElement {
  const { t } = useTranslation('notes');
  const navigate = useNavigate();
  const state = useVaultStatus((s) => s.state);
  const theme = useGraphTheme();
  const vaultMode = useSetting('vault.mode');
  const scope = useSetting('vault.graph_scope');
  const showOrphans = useSetting('graph.show_orphans');
  const showTasks = useSetting('graph.show_tasks');
  const showTags = useSetting('graph.show_tags');
  const showAttachments = useSetting('graph.show_attachments');
  const showEntities = useSetting('graph.show_entities');
  const repulsion = useSetting('graph.repulsion');
  const gravity = useSetting('graph.gravity');
  const linkDistance = useSetting('graph.link_distance');
  const nodeSize = useSetting('graph.node_size');
  const labelThreshold = useSetting('graph.label_threshold');
  const animate = useSetting('graph.animate');
  const colorBy = useSetting('graph.color_by');
  const groups = useSetting('graph.groups');
  const depth = useSetting('graph.local_depth');
  const activeNote = useNotesUi((s) => s.active);

  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [local, setLocal] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [newGroup, setNewGroup] = useState('');
  // Force values under a slider thumb that is still being dragged: the graph follows them at once.
  const [liveForces, setLiveForces] = useState<{
    repulsion?: number;
    gravity?: number;
    linkDistance?: number;
  }>({});
  const liveForce =
    (name: 'repulsion' | 'gravity' | 'linkDistance') =>
    (value: number | null): void => {
      setLiveForces((current) => {
        const { [name]: _dropped, ...rest } = current;
        return value === null ? rest : { ...rest, [name]: value };
      });
    };

  const full = useGraphData({
    scope,
    showOrphans,
    showTasks,
    showTags,
    showAttachments,
    showEntities,
    modifiedFrom: from ? Date.parse(`${from}T00:00:00`) : null,
    modifiedTo: to ? Date.parse(`${to}T23:59:59`) : null,
  });

  const data = useMemo(
    () => (full && local ? localSubgraph(full, local, depth) : full),
    [full, local, depth],
  );
  const highlight = useMemo(
    () => (data && query.trim() !== '' ? searchNodes(data, query) : null),
    [data, query],
  );

  const open = (node: GraphNode): void => {
    if (node.type === 'goal' && node.entityId && !node.path) {
      void navigate({ to: '/goals/$goalId', params: { goalId: node.entityId } });
    } else if (node.type === 'skill' && !node.path) {
      void navigate({ to: '/skills' });
    } else if (node.type === 'task') {
      void navigate({ to: '/today/all' });
    } else if (node.path) {
      const path = node.path;
      void navigate({ to: '/notes' }).then(() => notesActions.open(path));
    }
  };

  const select = (node: GraphNode | null, at: { x: number; y: number }): void => {
    if (!node) {
      setPreview(null);
      return;
    }
    setPreview({ node, x: at.x, y: at.y, snippet: '' });
    if (node.path) {
      getVaultRuntime()
        .notes.readNote(node.path)
        .then((note) => {
          const body = note.content
            .replace(/^---[\s\S]*?\n---\n?/, '')
            .replace(/\s+/g, ' ')
            .trim();
          setPreview((current) =>
            current?.node.id === node.id ? { ...current, snippet: body.slice(0, 220) } : current,
          );
        })
        .catch(() => undefined);
    }
  };

  const types: GraphNodeType[] = GRAPH_NODE_TYPES.filter((type) =>
    data?.nodes.some((n) => n.type === type),
  );

  if (state === 'idle' || state === 'opening') {
    return <p className="p-6 text-[13px] text-text-muted">{t('vault.opening')}</p>;
  }
  if (state === 'error') {
    return <EmptyState title={t('vault.error_title')} hint={t('vault.error_hint')} />;
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-xl border border-border bg-bg-elevated">
      <aside
        aria-label={t('graph.controls')}
        className="w-64 shrink-0 overflow-y-auto border-r border-border bg-bg-sunken/40"
      >
        <Group title={t('graph.search')}>
          <TextInput
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            placeholder={t('graph.search_placeholder')}
            aria-label={t('graph.search_placeholder')}
          />
        </Group>
        <Group title={t('graph.filters')}>
          <ToggleRow
            label={t('graph.orphans')}
            checked={showOrphans}
            onChange={(v) => void setSetting('graph.show_orphans', v)}
          />
          <ToggleRow
            label={t('graph.entities')}
            checked={showEntities}
            onChange={(v) => void setSetting('graph.show_entities', v)}
          />
          <ToggleRow
            label={t('graph.tasks')}
            checked={showTasks}
            onChange={(v) => void setSetting('graph.show_tasks', v)}
          />
          <ToggleRow
            label={t('graph.tags')}
            checked={showTags}
            onChange={(v) => void setSetting('graph.show_tags', v)}
          />
          <ToggleRow
            label={t('graph.attachments')}
            checked={showAttachments}
            onChange={(v) => void setSetting('graph.show_attachments', v)}
          />
          {vaultMode === 'obsidian' ? (
            <SegmentedControl<'app_folder' | 'entire_vault'>
              aria-label={t('graph.scope')}
              value={scope}
              onValueChange={(next) => void setSetting('vault.graph_scope', next)}
              options={[
                { value: 'app_folder', label: t('graph.scope_app') },
                { value: 'entire_vault', label: t('graph.scope_vault') },
              ]}
            />
          ) : null}
          <div className="flex flex-col gap-1 text-[12px] text-text-muted">
            {t('graph.modified')}
            <div className="flex items-center gap-1.5">
              <TextInput
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                }}
                aria-label={t('graph.date_from')}
                className="h-7 px-1.5 text-[12px]"
              />
              <span className="text-text-faint">—</span>
              <TextInput
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                }}
                aria-label={t('graph.date_to')}
                className="h-7 px-1.5 text-[12px]"
              />
            </div>
          </div>
        </Group>
        <Group title={t('graph.groups')}>
          <SegmentedControl<'type' | 'groups'>
            aria-label={t('graph.color_by')}
            value={colorBy}
            onValueChange={(next) => void setSetting('graph.color_by', next)}
            options={[
              { value: 'type', label: t('graph.color_type') },
              { value: 'groups', label: t('graph.color_groups') },
            ]}
          />
          {groups.map((group, index) => (
            <div key={`${group.query}:${String(index)}`} className="flex items-center gap-1.5">
              <input
                type="color"
                value={group.color}
                aria-label={t('graph.group_color')}
                onChange={(event) => {
                  void setSetting(
                    'graph.groups',
                    groups.map((g, i) => (i === index ? { ...g, color: event.target.value } : g)),
                  );
                }}
                className="size-6 shrink-0 cursor-pointer rounded border border-border bg-transparent"
              />
              <span
                className="min-w-0 flex-1 truncate text-[12px] text-text-muted"
                title={group.query}
              >
                {group.query}
              </span>
              <button
                type="button"
                aria-label={t('graph.remove_group')}
                onClick={() => {
                  void setSetting(
                    'graph.groups',
                    groups.filter((_, i) => i !== index),
                  );
                }}
                className="rounded p-1 text-text-faint hover:text-danger"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <form
            className="flex items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              const q = newGroup.trim();
              if (q === '' || groups.length >= 20) return;
              setNewGroup('');
              void setSetting('graph.groups', [
                ...groups,
                // Each new group starts with the next tint, so groups differ without any picking.
                { query: q, color: theme.groupColorAt(groups.length) },
              ]);
            }}
          >
            <TextInput
              value={newGroup}
              onChange={(event) => {
                setNewGroup(event.target.value);
              }}
              placeholder={t('graph.group_query')}
              aria-label={t('graph.group_query')}
              className="h-7 text-[12px]"
            />
            <Button
              type="submit"
              size="sm"
              disabled={newGroup.trim() === ''}
              aria-label={t('graph.add_group')}
            >
              <Plus size={13} />
            </Button>
          </form>
          <p className="text-[11px] text-text-faint">{t('graph.group_hint')}</p>
        </Group>
        <Group title={t('graph.forces')}>
          <Slider
            label={t('graph.repulsion')}
            settingKey="graph.repulsion"
            min={1}
            max={100}
            step={1}
            onLive={liveForce('repulsion')}
          />
          <Slider
            label={t('graph.gravity')}
            settingKey="graph.gravity"
            min={0}
            max={10}
            step={0.1}
            onLive={liveForce('gravity')}
          />
          <Slider
            label={t('graph.link_distance')}
            settingKey="graph.link_distance"
            min={1}
            max={50}
            step={1}
            onLive={liveForce('linkDistance')}
          />
          <Slider
            label={t('graph.node_size')}
            settingKey="graph.node_size"
            min={0.5}
            max={3}
            step={0.1}
          />
          <Slider
            label={t('graph.label_threshold')}
            settingKey="graph.label_threshold"
            min={0}
            max={40}
            step={1}
          />
          <ToggleRow
            label={t('graph.animate')}
            checked={animate}
            onChange={(v) => void setSetting('graph.animate', v)}
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              for (const key of [
                'graph.repulsion',
                'graph.gravity',
                'graph.link_distance',
                'graph.node_size',
                'graph.label_threshold',
              ] as const) {
                void resetSetting(key);
              }
            }}
          >
            <RotateCcw size={12} /> {t('graph.reset_forces')}
          </Button>
        </Group>
        <Group title={t('graph.local')}>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={local ? 'primary' : 'secondary'}
              disabled={!local && !activeNote}
              onClick={() => {
                if (local) setLocal(null);
                else if (activeNote)
                  setLocal(getVaultRuntime().index.recordByPath(activeNote)?.id ?? null);
              }}
            >
              {local ? t('graph.local_off') : t('graph.local_on')}
            </Button>
            <SegmentedControl<'1' | '2' | '3'>
              aria-label={t('graph.depth')}
              value={String(depth) as '1' | '2' | '3'}
              onValueChange={(next) => void setSetting('graph.local_depth', Number(next))}
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '3', label: '3' },
              ]}
            />
          </div>
        </Group>
        {types.length > 0 ? (
          <Group title={t('graph.legend')}>
            <ul className="flex flex-col gap-1">
              {types.map((type) => (
                <li key={type} className="flex items-center gap-2 text-[12px] text-text-muted">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: theme.typeColor(type) }}
                  />
                  {t(`graph.types.${type}`)}
                </li>
              ))}
            </ul>
          </Group>
        ) : null}
      </aside>

      <div className="relative min-w-0 flex-1 bg-bg">
        {data && data.nodes.length > 0 ? (
          <GraphCanvas
            data={data}
            colorOf={theme.colorOf}
            palette={theme.palette}
            forces={{
              repulsion: liveForces.repulsion ?? repulsion,
              gravity: liveForces.gravity ?? gravity,
              linkDistance: liveForces.linkDistance ?? linkDistance,
              nodeSize,
              labelThreshold,
              animate,
            }}
            highlight={highlight}
            selectedId={preview?.node.id ?? null}
            centerId={local}
            ariaLabel={t('graph.canvas_label')}
            fitLabel={t('graph.fit')}
            onSelect={select}
            onOpen={open}
          />
        ) : (
          <EmptyState
            title={t('graph.empty_title')}
            hint={t('graph.empty_hint')}
            className="h-full"
          />
        )}
        {data ? (
          <p
            className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-bg-overlay/80 px-2 py-1 text-[11px] text-text-faint"
            role="status"
          >
            {t('graph.counts', { nodes: data.nodes.length, edges: data.edges.length })}
          </p>
        ) : null}
        {preview ? (
          <div
            role="dialog"
            aria-label={preview.node.label}
            className={cn(
              'absolute z-10 w-64 rounded-xl border border-border bg-bg-overlay p-3 shadow-lg',
            )}
            style={{ left: Math.max(8, preview.x + 12), top: Math.max(8, preview.y + 12) }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-text">{preview.node.label}</p>
                <p className="text-[11px] text-text-faint">
                  {t(`graph.types.${preview.node.type}`)}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('graph.close_preview')}
                onClick={() => {
                  setPreview(null);
                }}
                className="rounded p-0.5 text-text-faint hover:text-text"
              >
                <X size={14} />
              </button>
            </div>
            {preview.snippet ? (
              <p className="mt-2 line-clamp-4 text-[12px] text-text-muted">{preview.snippet}</p>
            ) : null}
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  open(preview.node);
                }}
              >
                {t('graph.open')}
              </Button>
              {preview.node.path ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setLocal(preview.node.id);
                    setPreview(null);
                  }}
                >
                  {t('graph.show_local')}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
