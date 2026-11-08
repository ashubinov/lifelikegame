import { Bookmark, X } from 'lucide-react';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  isDefaultFilter,
  MAX_SAVED_VIEWS,
  type SavedView,
  type TaskFilter,
} from '@/domain/tasks/filter';
import { newId } from '@/lib/id';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { setSetting } from '../../settings/actions';
import { useSetting } from '../../settings/hooks';

interface SavedViewsProps {
  filter: TaskFilter;
  onApply: (filter: TaskFilter) => void;
}

/** Named filters ("Views") kept in the `tasks.saved_views` setting. */
export function SavedViews({ filter, onApply }: SavedViewsProps): ReactElement | null {
  const { t } = useTranslation('tasks');
  const views = useSetting('tasks.saved_views');
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  const persist = (next: SavedView[]): void => {
    setSetting('tasks.saved_views', next).catch((error: unknown) => {
      logger.error('failed to save task views', error);
    });
  };

  const save = (event: SyntheticEvent): void => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    persist([...views, { id: newId(), name: trimmed, filter }]);
    setName('');
    setNaming(false);
  };

  const canSave = !isDefaultFilter(filter) && views.length < MAX_SAVED_VIEWS;
  if (views.length === 0 && !canSave && !naming) return null;

  return (
    <div
      className="mb-4 flex flex-wrap items-center gap-2"
      role="group"
      aria-label={t('all.views')}
    >
      {views.map((view) => (
        <span
          key={view.id}
          className="inline-flex h-7 items-center rounded-md border border-border bg-bg-elevated text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              onApply(view.filter);
            }}
            className="h-full rounded-l-md px-2.5 text-text-muted transition-colors hover:bg-bg-hover hover:text-text"
          >
            {view.name}
          </button>
          <IconButton
            size="sm"
            label={t('all.view_delete', { name: view.name })}
            noTooltip
            onClick={() => {
              persist(views.filter((candidate) => candidate.id !== view.id));
            }}
            icon={<X size={12} strokeWidth={1.75} />}
            className="mr-0.5"
          />
        </span>
      ))}

      {naming ? (
        <form onSubmit={save} className="flex items-center gap-1.5">
          <TextInput
            autoFocus
            value={name}
            maxLength={60}
            onChange={(event) => {
              setName(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setNaming(false);
            }}
            aria-label={t('all.view_name')}
            placeholder={t('all.view_name')}
            className="h-7 w-44"
          />
          <Button type="submit" size="sm" variant="primary" disabled={name.trim() === ''}>
            {t('all.view_save_confirm')}
          </Button>
        </form>
      ) : canSave ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setNaming(true);
          }}
        >
          <Bookmark size={13} strokeWidth={1.75} aria-hidden="true" />
          {t('all.save_view')}
        </Button>
      ) : null}
    </div>
  );
}
