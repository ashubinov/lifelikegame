import { ExternalLink, FilePlus, FileText } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { titleFromPath } from '@/domain/notes/paths';
import { Button } from '@/ui/Button';
import { useSetting } from '../../settings/hooks';
import { notesActions } from '../actions';
import { useEntityMentions } from '../hooks';
import { useNotesUi } from '../store';
import { NameDialog } from './NameDialog';

interface Props {
  type: 'goal' | 'skill';
  id: string;
  title: string;
  /** Path of the entity's mirror note, if it has one. */
  notePath: string | null;
  /** A smaller layout for the skill panel. */
  compact?: boolean;
}

/**
 * The notes side of a goal or skill (docs/obsidian.md "Links between entities and notes"): its
 * mirror note, "create a note" with a link back, and the notes that mention it.
 */
export function EntityNotes({ type, id, title, notePath, compact = false }: Props): ReactElement {
  const { t } = useTranslation('notes');
  const mentions = useEntityMentions(type, id);
  const mirrorOn = useSetting(type === 'goal' ? 'vault.mirror_goals' : 'vault.mirror_skills');
  const vaultMode = useSetting('vault.mode');
  const [creating, setCreating] = useState(false);

  const openNote = (path: string): void => {
    useNotesUi.getState().requestOpen(path);
  };

  const create = (name: string): void => {
    setCreating(false);
    // The new note links back to the mirror note, so it shows up in the entity's mentions.
    const link = notePath ? `[[${titleFromPath(notePath)}]]` : title;
    void notesActions.create({ title: name, content: `${link}\n\n` }).then((record) => {
      if (record) openNote(record.path);
    });
  };

  return (
    <div className={compact ? 'flex flex-col gap-3' : 'flex flex-col gap-5'}>
      <section className="flex flex-col gap-2">
        {!compact ? (
          <h3 className="text-[13px] font-medium text-text">{t('entity.mirror')}</h3>
        ) : null}
        {notePath ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                openNote(notePath);
              }}
            >
              <FileText size={13} /> {t('entity.open_note')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void notesActions.openInObsidian(notePath)}
            >
              <ExternalLink size={13} />{' '}
              {vaultMode === 'obsidian'
                ? t('entity.open_obsidian')
                : t('entity.open_obsidian_vault')}
            </Button>
          </div>
        ) : (
          <p className="text-[12px] text-text-faint">
            {mirrorOn ? t('entity.mirror_pending') : t('entity.mirror_off')}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-medium text-text">{t('entity.mentions')}</h3>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setCreating(true);
            }}
          >
            <FilePlus size={13} /> {t('entity.create_note')}
          </Button>
        </div>
        {mentions.length === 0 ? (
          <p className="text-[12px] text-text-faint">{t('entity.no_mentions')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {mentions.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  onClick={() => {
                    openNote(note.path);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] text-text-muted hover:bg-bg-hover hover:text-text"
                >
                  <FileText size={13} className="shrink-0 text-text-faint" />
                  <span className="truncate">{note.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <NameDialog
        open={creating}
        title={t('entity.create_note')}
        label={t('dialogs.name_label')}
        initial={title}
        confirmLabel={t('dialogs.create')}
        onClose={() => {
          setCreating(false);
        }}
        onSubmit={create}
      />
    </div>
  );
}
