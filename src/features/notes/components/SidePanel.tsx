import { Link2, ListTree, Network, Target, Waypoints, Workflow } from 'lucide-react';
import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { localSubgraph } from '@/domain/notes/graph';
import { parseHeadings } from '@/domain/notes/parse';
import { splitSnippet } from '@/domain/notes/search';
import { titleFromPath } from '@/domain/notes/paths';
import { ICON_STROKE } from '@/app/shell/navItems';
import { useSetting } from '../../settings/hooks';
import { notesActions } from '../actions';
import { useGraphTheme } from '../graphTheme';
import { useBacklinks, useGraphData, useLinkedEntities, useUnlinkedMentions } from '../hooks';
import { getVaultRuntime } from '../runtime';
import { useNotesUi } from '../store';
import { GraphCanvas } from './GraphCanvas';

function Section({
  icon,
  title,
  count,
  children,
}: {
  icon: ReactNode;
  title: string;
  count?: number;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="border-b border-border px-3 py-3">
      <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-text-faint uppercase">
        {icon}
        {title}
        {count !== undefined && count > 0 ? (
          <span className="text-text-faint">· {count}</span>
        ) : null}
      </h3>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }): ReactElement {
  return <p className="text-[12px] text-text-faint">{text}</p>;
}

function LocalGraph({ path }: { path: string }): ReactElement {
  const { t } = useTranslation('notes');
  const depth = useSetting('graph.local_depth');
  const scope = useSetting('vault.graph_scope');
  const theme = useGraphTheme('bg-sunken');
  const repulsion = useSetting('graph.repulsion');
  const gravity = useSetting('graph.gravity');
  const linkDistance = useSetting('graph.link_distance');
  const nodeSize = useSetting('graph.node_size');
  const full = useGraphData({
    scope,
    showOrphans: true,
    showTasks: false,
    showTags: false,
    showAttachments: false,
    showEntities: true,
  });
  const centerId = getVaultRuntime().index.recordByPath(path)?.id ?? null;
  const data = useMemo(
    () => (full && centerId ? localSubgraph(full, centerId, depth) : { nodes: [], edges: [] }),
    [full, centerId, depth],
  );
  if (data.nodes.length <= 1) return <Empty text={t('panel.local_graph_empty')} />;
  return (
    <div className="h-52 overflow-hidden rounded-lg border border-border bg-bg-sunken">
      <GraphCanvas
        data={data}
        colorOf={theme.colorOf}
        palette={theme.palette}
        forces={{ repulsion, gravity, linkDistance, nodeSize, labelThreshold: 0, animate: false }}
        highlight={null}
        centerId={centerId}
        ariaLabel={t('panel.local_graph')}
        onOpen={(node) => {
          if (node.path) void notesActions.open(node.path);
        }}
        onSelect={(node) => {
          if (node?.path) void notesActions.open(node.path);
        }}
      />
    </div>
  );
}

/** The right column of the Notes page for the active note (docs/features/notes-and-graph.md). */
export function SidePanel({ path }: { path: string }): ReactElement {
  const { t } = useTranslation('notes');
  const text = useNotesUi((s) => s.buffers[path]?.text ?? '');
  const backlinks = useBacklinks(path);
  const unlinked = useUnlinkedMentions(path);
  const entities = useLinkedEntities(path);
  const headings = useMemo(() => parseHeadings(text), [text]);

  return (
    <aside aria-label={t('panel.title')} className="h-full overflow-y-auto">
      <Section
        icon={<Link2 size={12} strokeWidth={ICON_STROKE} />}
        title={t('panel.backlinks')}
        count={backlinks.length}
      >
        {backlinks.length === 0 ? (
          <Empty text={t('panel.no_backlinks')} />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {backlinks.map((link) => (
              <li key={link.noteId}>
                <button
                  type="button"
                  onClick={() => void notesActions.open(link.path)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[13px] text-text-muted hover:bg-bg-hover hover:text-text"
                >
                  <span className="truncate">{link.title}</span>
                  {link.links > 1 ? (
                    <span className="text-[11px] text-text-faint">{link.links}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
        {unlinked.length > 0 ? (
          <div className="mt-3">
            <h4 className="mb-1 text-[11px] text-text-faint">
              {t('panel.unlinked')} · {unlinked.length}
            </h4>
            <ul className="flex flex-col gap-0.5">
              {unlinked.map((mention) => (
                <li key={mention.noteId}>
                  <button
                    type="button"
                    onClick={() => void notesActions.open(mention.path)}
                    className="flex w-full flex-col gap-0.5 rounded-md px-2 py-1 text-left hover:bg-bg-hover"
                  >
                    <span className="truncate text-[13px] text-text-muted">{mention.title}</span>
                    <span className="line-clamp-2 text-[11px] text-text-faint">
                      {splitSnippet(mention.snippet).map((part, index) =>
                        part.match ? (
                          <mark key={index} className="bg-transparent text-accent">
                            {part.text}
                          </mark>
                        ) : (
                          <span key={index}>{part.text}</span>
                        ),
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Section>

      <Section
        icon={<ListTree size={12} strokeWidth={ICON_STROKE} />}
        title={t('panel.outline')}
        count={headings.length}
      >
        {headings.length === 0 ? (
          <Empty text={t('panel.no_headings')} />
        ) : (
          <ul className="flex flex-col">
            {headings.map((heading, index) => (
              <li key={`${String(heading.line)}:${String(index)}`}>
                <button
                  type="button"
                  onClick={() => {
                    useNotesUi.getState().requestJump(path, null, heading.line);
                  }}
                  className="block w-full truncate rounded-md py-1 pr-2 text-left text-[13px] text-text-muted hover:bg-bg-hover hover:text-text"
                  style={{ paddingLeft: 8 + (heading.level - 1) * 12 }}
                >
                  {heading.text}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        icon={<Target size={12} strokeWidth={ICON_STROKE} />}
        title={t('panel.entities')}
        count={entities.length}
      >
        {entities.length === 0 ? (
          <Empty text={t('panel.no_entities')} />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {entities.map((entity) => (
              <li key={`${entity.type}:${entity.id}`}>
                {entity.type === 'goal' ? (
                  <Link
                    to="/goals/$goalId"
                    params={{ goalId: entity.id }}
                    className="flex items-center gap-2 rounded-md px-2 py-1 text-[13px] text-text-muted hover:bg-bg-hover hover:text-text"
                  >
                    <Target size={13} className="shrink-0 text-text-faint" />
                    <span className="truncate">{entity.title}</span>
                  </Link>
                ) : (
                  <Link
                    to="/skills"
                    className="flex items-center gap-2 rounded-md px-2 py-1 text-[13px] text-text-muted hover:bg-bg-hover hover:text-text"
                  >
                    <Network size={13} className="shrink-0 text-text-faint" />
                    <span className="truncate">{entity.title}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        icon={<Workflow size={12} strokeWidth={ICON_STROKE} />}
        title={t('panel.local_graph')}
      >
        <LocalGraph path={path} />
        <Link
          to="/graph"
          className="mt-2 flex items-center gap-1.5 text-[12px] text-text-muted hover:text-text"
        >
          <Waypoints size={12} /> {t('panel.open_graph')}
        </Link>
      </Section>
      <p className="px-3 py-3 text-[11px] text-text-faint">{titleFromPath(path)}</p>
    </aside>
  );
}
