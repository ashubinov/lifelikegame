import {
  ArrowDownAZ,
  ChevronDown,
  ChevronRight,
  Clock,
  CopyPlus,
  ExternalLink,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Lock,
  MoveRight,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { buildFileTree, ancestorFolders, type TreeNode } from '@/domain/notes/tree';
import { splitSnippet } from '@/domain/notes/search';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import {
  ContextContent,
  ContextItem,
  ContextRoot,
  ContextSeparator,
  ContextTrigger,
} from '@/ui/ContextMenu';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { ICON_STROKE } from '@/app/shell/navItems';
import { setSetting } from '../../settings/actions';
import { useSetting } from '../../settings/hooks';
import { notesActions } from '../actions';
import { useNoteSearch, useVaultTree } from '../hooks';
import { useNotesUi } from '../store';
import { useNoteDialogs } from './dialogsStore';

const INDENT = 14;

function NoteRow({ node, depth }: { node: TreeNode; depth: number }): ReactElement {
  const { t } = useTranslation('notes');
  const active = useNotesUi((s) => s.active === node.path);
  const open = useNoteDialogs((s) => s.open);
  const title = node.name.replace(/\.md$/i, '');
  return (
    <ContextRoot>
      <ContextTrigger asChild>
        <button
          type="button"
          onClick={() => void notesActions.open(node.path)}
          className={cn(
            'group flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] transition-colors',
            active ? 'bg-bg-active text-text' : 'text-text-muted hover:bg-bg-hover hover:text-text',
          )}
          style={{ paddingLeft: 8 + depth * INDENT + 16 }}
          title={node.path}
        >
          <FileText size={14} strokeWidth={ICON_STROKE} className="shrink-0 text-text-faint" />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {node.readOnly ? (
            <Lock size={11} className="shrink-0 text-text-faint" aria-label={t('tree.read_only')} />
          ) : null}
        </button>
      </ContextTrigger>
      <ContextContent>
        <ContextItem
          icon={<FileText size={14} />}
          onSelect={() => void notesActions.open(node.path)}
        >
          {t('menu.open')}
        </ContextItem>
        <ContextItem
          icon={<ExternalLink size={14} />}
          onSelect={() => void notesActions.openInObsidian(node.path)}
        >
          {t('menu.open_obsidian')}
        </ContextItem>
        <ContextItem
          icon={<FolderSearch size={14} />}
          onSelect={() => void notesActions.reveal(node.path)}
        >
          {t('menu.reveal')}
        </ContextItem>
        {node.readOnly ? null : (
          <>
            <ContextSeparator />
            <ContextItem
              icon={<Pencil size={14} />}
              onSelect={() => {
                open({ kind: 'rename-note', path: node.path });
              }}
            >
              {t('menu.rename')}
            </ContextItem>
            <ContextItem
              icon={<MoveRight size={14} />}
              onSelect={() => {
                open({ kind: 'move', path: node.path });
              }}
            >
              {t('menu.move')}
            </ContextItem>
            <ContextItem
              tone="danger"
              icon={<Trash2 size={14} />}
              onSelect={() => {
                open({ kind: 'delete-note', path: node.path });
              }}
            >
              {t('menu.delete')}
            </ContextItem>
          </>
        )}
      </ContextContent>
    </ContextRoot>
  );
}

function FolderRow({ node, depth }: { node: TreeNode; depth: number }): ReactElement {
  const { t } = useTranslation('notes');
  const expanded = useNotesUi((s) => s.expanded.includes(node.path));
  const toggle = useNotesUi((s) => s.toggleFolder);
  const open = useNoteDialogs((s) => s.open);
  const Icon = expanded ? FolderOpen : Folder;
  return (
    <div>
      <ContextRoot>
        <ContextTrigger asChild>
          <button
            type="button"
            onClick={() => {
              toggle(node.path);
            }}
            aria-expanded={expanded}
            className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] text-text-muted transition-colors hover:bg-bg-hover hover:text-text"
            style={{ paddingLeft: 8 + depth * INDENT }}
            title={node.path}
          >
            {expanded ? (
              <ChevronDown
                size={13}
                strokeWidth={ICON_STROKE}
                className="shrink-0 text-text-faint"
              />
            ) : (
              <ChevronRight
                size={13}
                strokeWidth={ICON_STROKE}
                className="shrink-0 text-text-faint"
              />
            )}
            <Icon size={14} strokeWidth={ICON_STROKE} className="shrink-0 text-text-faint" />
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            {node.readOnly ? (
              <Lock
                size={11}
                className="shrink-0 text-text-faint"
                aria-label={t('tree.read_only')}
              />
            ) : null}
          </button>
        </ContextTrigger>
        <ContextContent>
          {node.readOnly ? (
            <ContextItem
              icon={<FolderSearch size={14} />}
              onSelect={() => void notesActions.reveal(node.path)}
            >
              {t('menu.reveal')}
            </ContextItem>
          ) : (
            <>
              <ContextItem
                icon={<FilePlus size={14} />}
                onSelect={() => {
                  open({ kind: 'new-note', folder: node.path });
                }}
              >
                {t('menu.new_note_here')}
              </ContextItem>
              <ContextItem
                icon={<CopyPlus size={14} />}
                onSelect={() => {
                  open({ kind: 'from-template', folder: node.path });
                }}
              >
                {t('menu.new_from_template')}
              </ContextItem>
              <ContextItem
                icon={<FolderPlus size={14} />}
                onSelect={() => {
                  open({ kind: 'new-folder', parent: node.path });
                }}
              >
                {t('menu.new_folder_here')}
              </ContextItem>
              <ContextSeparator />
              <ContextItem
                icon={<Pencil size={14} />}
                onSelect={() => {
                  open({ kind: 'rename-folder', path: node.path });
                }}
              >
                {t('menu.rename')}
              </ContextItem>
              <ContextItem
                icon={<FolderSearch size={14} />}
                onSelect={() => void notesActions.reveal(node.path)}
              >
                {t('menu.reveal')}
              </ContextItem>
              <ContextItem
                tone="danger"
                icon={<Trash2 size={14} />}
                onSelect={() => {
                  open({ kind: 'delete-folder', path: node.path });
                }}
              >
                {t('menu.delete')}
              </ContextItem>
            </>
          )}
        </ContextContent>
      </ContextRoot>
      {expanded ? <Nodes nodes={node.children} depth={depth + 1} /> : null}
    </div>
  );
}

function Nodes({ nodes, depth }: { nodes: TreeNode[]; depth: number }): ReactElement {
  return (
    <div role={depth === 0 ? 'tree' : 'group'}>
      {nodes.map((node) =>
        node.kind === 'folder' ? (
          <FolderRow key={node.path} node={node} depth={depth} />
        ) : (
          <NoteRow key={node.path} node={node} depth={depth} />
        ),
      )}
    </div>
  );
}

function SearchResults({ query }: { query: string }): ReactElement {
  const { t } = useTranslation('notes');
  const hits = useNoteSearch(query);
  if (hits.length === 0) {
    return (
      <p className="px-3 py-6 text-center text-[12px] text-text-faint">{t('tree.no_results')}</p>
    );
  }
  return (
    <ul className="flex flex-col gap-0.5" aria-label={t('tree.results')}>
      {hits.map((hit) => (
        <li key={hit.id}>
          <button
            type="button"
            onClick={() => void notesActions.open(hit.path)}
            className="flex w-full flex-col gap-0.5 rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-bg-hover"
          >
            <span className="truncate text-[13px] text-text">{hit.title}</span>
            <span className="truncate text-[11px] text-text-faint">{hit.path}</span>
            {hit.snippet ? (
              <span className="line-clamp-2 text-[12px] text-text-muted">
                {splitSnippet(hit.snippet).map((part, index) =>
                  part.match ? (
                    <mark key={index} className="rounded-sm bg-accent-soft px-0.5 text-text">
                      {part.text}
                    </mark>
                  ) : (
                    <span key={index}>{part.text}</span>
                  ),
                )}
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The left column of the Notes page: search, new note / folder, sort, and the folder tree. */
export function FileTree(): ReactElement {
  const { t } = useTranslation('notes');
  const tree = useVaultTree();
  const query = useNotesUi((s) => s.treeQuery);
  const setQuery = useNotesUi((s) => s.setTreeQuery);
  const sort = useSetting('notes.sort');
  const scope = useSetting('notes.tree_scope');
  const mode = useSetting('vault.mode');
  const openDialog = useNoteDialogs((s) => s.open);
  const active = useNotesUi((s) => s.active);
  const expand = useNotesUi((s) => s.expand);

  const nodes = useMemo(() => {
    if (!tree) return [];
    return buildFileTree(tree.entries, {
      root: scope === 'app' ? tree.appFolder : '',
      appFolder: tree.appFolder,
      sort,
      createdAt: tree.createdAt,
    });
  }, [tree, sort, scope]);

  const appFolder = tree?.appFolder ?? '';
  const searching = query.trim() !== '';
  const sorts = [
    { value: 'name', label: t('tree.sort_name'), icon: <ArrowDownAZ size={14} /> },
    { value: 'modified', label: t('tree.sort_modified'), icon: <Clock size={14} /> },
    { value: 'created', label: t('tree.sort_created'), icon: <Clock size={14} /> },
  ] as const;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 border-b border-border p-2.5">
        <div className="relative">
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-faint"
          />
          <TextInput
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            placeholder={t('tree.search_placeholder')}
            aria-label={t('tree.search_placeholder')}
            className="pr-7 pl-8"
          />
          {searching ? (
            <button
              type="button"
              aria-label={t('tree.clear_search')}
              onClick={() => {
                setQuery('');
              }}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-text-faint hover:text-text"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            label={t('tree.new_note')}
            icon={<FilePlus size={15} strokeWidth={ICON_STROKE} />}
            onClick={() => {
              openDialog({ kind: 'new-note' });
            }}
          />
          <IconButton
            label={t('tree.new_folder')}
            icon={<FolderPlus size={15} strokeWidth={ICON_STROKE} />}
            onClick={() => {
              openDialog({ kind: 'new-folder', parent: appFolder });
            }}
          />
          <IconButton
            label={t('menu.new_from_template')}
            icon={<CopyPlus size={15} strokeWidth={ICON_STROKE} />}
            onClick={() => {
              openDialog({ kind: 'from-template' });
            }}
          />
          <span className="flex-1" />
          <MenuRoot>
            <MenuTrigger asChild>
              <IconButton
                label={t('tree.sort')}
                icon={<ArrowDownAZ size={15} strokeWidth={ICON_STROKE} />}
              />
            </MenuTrigger>
            <MenuContent>
              {sorts.map((item) => (
                <MenuItem
                  key={item.value}
                  icon={item.icon}
                  shortcut={sort === item.value ? '✓' : undefined}
                  onSelect={() => void setSetting('notes.sort', item.value)}
                >
                  {item.label}
                </MenuItem>
              ))}
            </MenuContent>
          </MenuRoot>
        </div>
        {mode === 'obsidian' ? (
          <div className="flex rounded-md border border-border bg-bg-sunken p-0.5 text-[11px]">
            {(['app', 'vault'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={scope === value}
                onClick={() => void setSetting('notes.tree_scope', value)}
                className={cn(
                  'flex-1 rounded-sm px-2 py-1 transition-colors',
                  scope === value
                    ? 'bg-bg-elevated text-text shadow-sm'
                    : 'text-text-muted hover:text-text',
                )}
              >
                {t(value === 'app' ? 'tree.scope_app' : 'tree.scope_vault')}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {searching ? (
          <SearchResults query={query} />
        ) : nodes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <p className="text-[13px] text-text">{t('tree.empty_title')}</p>
            <p className="text-[12px] text-text-muted">{t('tree.empty_hint')}</p>
            <Button
              size="sm"
              onClick={() => {
                openDialog({ kind: 'new-note' });
              }}
            >
              {t('tree.new_note')}
            </Button>
          </div>
        ) : (
          <Nodes nodes={nodes} depth={0} />
        )}
      </div>
      {active ? (
        <button
          type="button"
          onClick={() => {
            expand(ancestorFolders(active));
          }}
          className="border-t border-border px-3 py-1.5 text-left text-[11px] text-text-faint hover:text-text"
        >
          {t('tree.reveal_active')}
        </button>
      ) : null}
    </div>
  );
}
