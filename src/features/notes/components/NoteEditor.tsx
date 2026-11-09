import {
  AlertTriangle,
  Check,
  ExternalLink,
  FileWarning,
  Lock,
  MoreHorizontal,
  PanelRight,
  RefreshCw,
} from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { collapseDiff, diffLines } from '@/domain/notes/diff';
import { titleFromPath } from '@/domain/notes/paths';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { ICON_STROKE } from '@/app/shell/navItems';
import { setSetting } from '../../settings/actions';
import { useSetting } from '../../settings/hooks';
import { notesActions, getEditorSession } from '../actions';
import { useNotesUi, isDirty } from '../store';
import { useNoteContext } from '../useNoteContext';
import { CodeEditor } from './CodeEditor';
import { runWithOutsideCheck, useNoteDialogs } from './dialogsStore';
import { PropertiesPanel } from './PropertiesPanel';
import { ReadingView } from './ReadingView';
import '../notes.css';

type Mode = 'live' | 'source' | 'reading';

function DiffView({ mine, theirs }: { mine: string; theirs: string }): ReactElement {
  const { t } = useTranslation('notes');
  const lines = useMemo(() => collapseDiff(diffLines(mine, theirs)), [mine, theirs]);
  return (
    <pre
      className="max-h-56 overflow-auto rounded-md border border-border bg-bg-sunken p-2 text-[12px] leading-5"
      aria-label={t('editor.diff')}
    >
      {lines.map((line, index) =>
        line.kind === 'gap' ? (
          <div key={index} className="text-text-faint">
            {t('editor.diff_gap', { count: line.count })}
          </div>
        ) : (
          <div
            key={index}
            className={cn(
              'whitespace-pre-wrap',
              line.kind === 'add' && 'bg-success-soft text-success',
              line.kind === 'remove' && 'bg-danger-soft text-danger',
            )}
          >
            {line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '− ' : '  '}
            {line.text}
          </div>
        ),
      )}
    </pre>
  );
}

/** One open note: title, mode switch, banners, properties and the editor / reading view. */
export function NoteEditor({ path }: { path: string }): ReactElement {
  const { t } = useTranslation('notes');
  const buffer = useNotesUi((s) => s.buffers[path]);
  const panelOpen = useNotesUi((s) => s.panelOpen);
  const setPanelOpen = useNotesUi((s) => s.setPanelOpen);
  const setQuery = useNotesUi((s) => s.setTreeQuery);
  const savedMode = useSetting('notes.mode');
  const livePreview = useSetting('editor.live_preview');
  const vim = useSetting('editor.vim_mode');
  const spellcheck = useSetting('editor.spellcheck');
  const fontFamily = useSetting('editor.font_family');
  const vaultMode = useSetting('vault.mode');
  const readOnly = buffer?.readOnly ?? true;
  const context = useNoteContext(path, readOnly || buffer?.status !== 'ready');
  const session = getEditorSession();
  const [showDiff, setShowDiff] = useState(false);
  const [title, setTitle] = useState(titleFromPath(path));

  // "Live preview" can be switched off in Settings: the live mode then shows plain source.
  const mode: Mode = savedMode === 'live' && !livePreview ? 'source' : savedMode;

  if (!buffer || buffer.status === 'loading') {
    return <div className="p-6 text-[13px] text-text-muted">{t('editor.loading')}</div>;
  }
  if (buffer.status === 'missing' || buffer.status === 'error') {
    return (
      <div className="flex flex-col items-center gap-3 p-10 text-center">
        <FileWarning size={28} className="text-warning" />
        <p className="text-[14px] text-text">{t('editor.missing')}</p>
        <p className="max-w-md text-[12px] text-text-muted">
          {buffer.error ?? t('editor.missing_hint')}
        </p>
        <Button
          onClick={() => {
            session.close(path);
          }}
        >
          {t('tabs.close')}
        </Button>
      </div>
    );
  }

  const dirty = isDirty(buffer);
  const commitTitle = (): void => {
    const next = title.trim();
    if (next === '' || next === titleFromPath(path) || readOnly) {
      setTitle(titleFromPath(path));
      return;
    }
    void runWithOutsideCheck(path, (updateOutside) =>
      notesActions.rename(path, next, updateOutside),
    );
  };

  const hasObsidian = vaultMode === 'obsidian';
  const status = buffer.error
    ? t('editor.error_save')
    : buffer.saving
      ? t('editor.saving')
      : dirty
        ? t('editor.unsaved')
        : t('editor.saved');

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="mx-auto flex w-full max-w-[800px] items-center gap-2 px-4 pt-4 pb-2">
        {readOnly ? (
          <Lock
            size={14}
            className="shrink-0 text-text-faint"
            aria-label={t('editor.read_only_badge')}
          />
        ) : null}
        <input
          value={title}
          readOnly={readOnly}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setTitle(titleFromPath(path));
              event.currentTarget.blur();
            }
          }}
          aria-label={t('editor.title_placeholder')}
          placeholder={t('editor.title_placeholder')}
          className="min-w-0 flex-1 bg-transparent text-[22px] font-semibold text-text outline-none placeholder:text-text-faint"
        />
        <span className="shrink-0 text-[11px] text-text-faint" role="status">
          {status}
        </span>
        <SegmentedControl<Mode>
          aria-label={t('editor.mode_label')}
          value={mode}
          onValueChange={(next) => void setSetting('notes.mode', next)}
          options={[
            { value: 'live', label: t('editor.mode_live') },
            { value: 'source', label: t('editor.mode_source') },
            { value: 'reading', label: t('editor.mode_reading') },
          ]}
        />
        <MenuRoot>
          <MenuTrigger asChild>
            <IconButton
              label={t('editor.more')}
              icon={<MoreHorizontal size={16} strokeWidth={ICON_STROKE} />}
            />
          </MenuTrigger>
          <MenuContent>
            <MenuItem
              icon={<ExternalLink size={14} />}
              onSelect={() => void notesActions.openInObsidian(path)}
            >
              {hasObsidian ? t('menu.open_obsidian') : t('menu.open_obsidian_vault')}
            </MenuItem>
            <MenuItem onSelect={() => void notesActions.openExternally(path)}>
              {t('menu.open_external')}
            </MenuItem>
            <MenuItem onSelect={() => void notesActions.reveal(path)}>{t('menu.reveal')}</MenuItem>
            {readOnly ? null : (
              <>
                <MenuItem
                  onSelect={() => {
                    useNoteDialogs.getState().open({ kind: 'rename-note', path });
                  }}
                >
                  {t('menu.rename')}
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    useNoteDialogs.getState().open({ kind: 'move', path });
                  }}
                >
                  {t('menu.move')}
                </MenuItem>
                <MenuItem
                  tone="danger"
                  onSelect={() => {
                    useNoteDialogs.getState().open({ kind: 'delete-note', path });
                  }}
                >
                  {t('menu.delete')}
                </MenuItem>
              </>
            )}
          </MenuContent>
        </MenuRoot>
        <IconButton
          label={t(panelOpen ? 'panel.hide' : 'panel.show')}
          variant={panelOpen ? 'active' : 'ghost'}
          icon={<PanelRight size={16} strokeWidth={ICON_STROKE} />}
          onClick={() => {
            setPanelOpen(!panelOpen);
          }}
        />
      </header>

      {readOnly ? (
        <p className="mx-auto mb-1 flex w-full max-w-[800px] items-center gap-2 px-4 text-[12px] text-text-muted">
          <Lock size={12} /> {t('editor.read_only_banner')}
        </p>
      ) : null}

      {buffer.conflict ? (
        <div role="alert" className="mx-auto mb-2 w-full max-w-[800px] px-4">
          <div className="flex flex-col gap-2 rounded-lg border border-warning bg-warning-soft p-3">
            <p className="flex items-center gap-2 text-[13px] text-text">
              <AlertTriangle size={15} className="text-warning" /> {t('editor.external_banner')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setShowDiff(false);
                  void session.reload(path);
                }}
              >
                <RefreshCw size={13} /> {t('editor.load_disk')}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setShowDiff(false);
                  void session.keepMine(path);
                }}
              >
                <Check size={13} /> {t('editor.keep_mine')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setShowDiff(!showDiff);
                }}
              >
                {showDiff ? t('editor.hide_diff') : t('editor.show_diff')}
              </Button>
            </div>
            {showDiff && buffer.diskText !== null ? (
              <DiffView mine={buffer.text} theirs={buffer.diskText} />
            ) : null}
          </div>
        </div>
      ) : null}

      {buffer.error ? (
        <p role="alert" className="mx-auto mb-2 w-full max-w-[800px] px-4 text-[12px] text-danger">
          {t('editor.error_save')}: {buffer.error}
        </p>
      ) : null}

      <PropertiesPanel
        text={buffer.text}
        readOnly={readOnly}
        onChange={(text) => {
          session.edit(path, text);
        }}
      />

      <div className="min-h-0 flex-1">
        {mode === 'reading' ? (
          <div className="h-full overflow-y-auto">
            <ReadingView
              text={buffer.text}
              context={context}
              onChange={(text) => {
                session.edit(path, text);
              }}
              onTag={setQuery}
            />
          </div>
        ) : (
          <CodeEditor
            context={context}
            value={buffer.text}
            mode={mode}
            vim={vim}
            spellcheck={spellcheck}
            fontFamily={fontFamily}
            placeholder={t('editor.empty_hint')}
            onChange={(text) => {
              session.edit(path, text);
            }}
            onSave={() => {
              void session.save(path);
            }}
          />
        )}
      </div>
    </div>
  );
}
