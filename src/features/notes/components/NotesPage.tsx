import { Link } from '@tanstack/react-router';
import { CalendarDays, FileText, Loader2, Lock, Plus, X } from 'lucide-react';
import { useEffect, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ancestorFolders } from '@/domain/notes/tree';
import { titleFromPath } from '@/domain/notes/paths';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { ICON_STROKE } from '@/app/shell/navItems';
import { flushEditorSession, notesActions, restoreNotesSession } from '../actions';
import { startVault, useVaultStatus } from '../runtime';
import { isDirty, useNotesUi } from '../store';
import { FileTree } from './FileTree';
import { useNoteDialogs } from './dialogsStore';
import { NoteDialogs } from './NoteDialogs';
import { NoteEditor } from './NoteEditor';
import { SidePanel } from './SidePanel';

function Tabs(): ReactElement {
  const { t } = useTranslation('notes');
  const tabs = useNotesUi((s) => s.tabs);
  const active = useNotesUi((s) => s.active);
  const buffers = useNotesUi((s) => s.buffers);
  return (
    <div
      role="tablist"
      aria-label={t('tabs.label')}
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto border-b border-border px-2 pt-1.5"
    >
      {tabs.map((path) => {
        const selected = path === active;
        const buffer = buffers[path];
        const dirty = buffer ? isDirty(buffer) : false;
        return (
          <div
            key={path}
            className={cn(
              'group flex h-8 max-w-52 shrink-0 items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-[13px]',
              selected
                ? 'border-border bg-bg text-text'
                : 'border-transparent text-text-muted hover:bg-bg-hover hover:text-text',
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => void notesActions.activate(path)}
              onAuxClick={(event) => {
                if (event.button === 1) notesActions.close(path);
              }}
              className="flex min-w-0 items-center gap-1.5"
              title={path}
            >
              {buffer?.readOnly ? (
                <Lock size={11} className="shrink-0 text-text-faint" />
              ) : (
                <FileText size={13} className="shrink-0 text-text-faint" />
              )}
              <span className="truncate">{titleFromPath(path)}</span>
              {dirty ? (
                <span
                  aria-label={t('tabs.modified')}
                  className="size-1.5 shrink-0 rounded-full bg-accent"
                />
              ) : null}
            </button>
            <button
              type="button"
              aria-label={t('tabs.close')}
              onClick={() => {
                notesActions.close(path);
              }}
              className="rounded p-0.5 text-text-faint opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <IconButton
        label={t('tree.new_note')}
        size="sm"
        icon={<Plus size={14} strokeWidth={ICON_STROKE} />}
        onClick={() => {
          useNoteDialogs.getState().open({ kind: 'new-note' });
        }}
      />
    </div>
  );
}

function VaultProblem(): ReactElement {
  const { t } = useTranslation('notes');
  const error = useVaultStatus((s) => s.error);
  return (
    <EmptyState
      title={t('vault.error_title')}
      hint={error ?? t('vault.error_hint')}
      action={
        <div className="flex gap-2">
          <Button
            onClick={() => {
              void startVault();
            }}
          >
            {t('vault.retry')}
          </Button>
          <Link
            to="/settings"
            className="inline-flex h-8 items-center rounded-md border border-border px-3.5 text-[13px] text-text hover:bg-bg-hover"
          >
            {t('vault.open_settings')}
          </Link>
        </div>
      }
    />
  );
}

/** Notes (docs/features/notes-and-graph.md): file tree | editor with tabs | backlinks & friends. */
export function NotesPage(): ReactElement {
  const { t } = useTranslation('notes');
  const state = useVaultStatus((s) => s.state);
  const active = useNotesUi((s) => s.active);
  const panelOpen = useNotesUi((s) => s.panelOpen);
  const expand = useNotesUi((s) => s.expand);
  const restored = useRef(false);

  useEffect(() => {
    if (state !== 'ready' || restored.current) return;
    restored.current = true;
    if (useNotesUi.getState().tabs.length === 0) restoreNotesSession().catch(() => undefined);
  }, [state]);

  useEffect(() => {
    if (active) expand(ancestorFolders(active));
  }, [active, expand]);

  // Leaving the page (or the app losing focus) saves what is pending.
  useEffect(() => {
    const flush = (): void => {
      void flushEditorSession();
    };
    window.addEventListener('blur', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('blur', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, []);

  if (state === 'error') return <VaultProblem />;
  if (state === 'idle' || state === 'opening') {
    return (
      <div
        className="flex h-full items-center justify-center gap-2 text-[13px] text-text-muted"
        role="status"
      >
        <Loader2 size={16} className="animate-spin" /> {t('vault.opening')}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {state === 'scanning' ? (
        <p role="status" className="mb-2 flex items-center gap-2 text-[12px] text-text-muted">
          <Loader2 size={13} className="animate-spin" /> {t('vault.scanning')}
        </p>
      ) : null}
      <div
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-bg-elevated',
          panelOpen && active
            ? 'grid-cols-[250px_minmax(0,1fr)_290px]'
            : 'grid-cols-[250px_minmax(0,1fr)]',
        )}
      >
        <nav
          aria-label={t('tree.label')}
          className="min-h-0 border-r border-border bg-bg-sunken/40"
        >
          <FileTree />
        </nav>
        <section className="flex min-h-0 min-w-0 flex-col bg-bg">
          <Tabs />
          <div className="min-h-0 flex-1">
            {active ? (
              <NoteEditor key={active} path={active} />
            ) : (
              <EmptyState
                title={t('editor.none_title')}
                hint={t('editor.none_hint')}
                action={
                  <div className="flex gap-2">
                    <Button
                      variant="primary"
                      onClick={() => {
                        useNoteDialogs.getState().open({ kind: 'new-note' });
                      }}
                    >
                      {t('tree.new_note')}
                    </Button>
                    <Button
                      onClick={() => {
                        void notesActions.openDaily();
                      }}
                    >
                      <CalendarDays size={14} /> {t('editor.open_daily')}
                    </Button>
                  </div>
                }
              />
            )}
          </div>
        </section>
        {panelOpen && active ? (
          <div className="min-h-0 border-l border-border bg-bg-sunken/40">
            <SidePanel path={active} />
          </div>
        ) : null}
      </div>
      <NoteDialogs />
    </div>
  );
}
