import { X } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeTags } from '@/domain/tasks/types';
import { Chip } from '@/ui/Chip';
import { TextInput } from '@/ui/Input';
import { useUsedTags } from '../hooks';

interface TagsEditorProps {
  tags: readonly string[];
  onChange: (tags: string[]) => void;
}

/** Tag chips with an input: Enter or comma adds, Backspace on an empty input removes the last. */
export function TagsEditor({ tags, onChange }: TagsEditorProps): ReactElement {
  const { t } = useTranslation('tasks');
  const suggestions = useUsedTags();
  const listId = useId();
  const [draft, setDraft] = useState('');

  const add = (): void => {
    const next = normalizeTags([...tags, ...draft.split(',')]);
    setDraft('');
    if (next.length !== tags.length) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add();
    } else if (event.key === 'Backspace' && draft === '' && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div>
      {tags.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li key={tag}>
              <Chip className="h-6 gap-1 pr-1 text-[12px]">
                #{tag}
                <button
                  type="button"
                  aria-label={t('detail.tag_remove', { tag })}
                  onClick={() => {
                    onChange(tags.filter((existing) => existing !== tag));
                  }}
                  className="rounded-sm p-0.5 opacity-70 transition-opacity hover:opacity-100"
                >
                  <X size={11} strokeWidth={2} />
                </button>
              </Chip>
            </li>
          ))}
        </ul>
      ) : null}
      <TextInput
        value={draft}
        list={listId}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onKeyDown={onKeyDown}
        onBlur={add}
        aria-label={t('detail.tags')}
        placeholder={t('detail.tags_placeholder')}
      />
      <datalist id={listId}>
        {suggestions
          .filter((tag) => !tags.some((existing) => existing.toLowerCase() === tag.toLowerCase()))
          .map((tag) => (
            <option key={tag} value={tag} />
          ))}
      </datalist>
    </div>
  );
}
