import { ChevronDown, ChevronRight, Lock, Plus, X } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { patchFrontmatter, splitFrontmatter } from '@/domain/notes/frontmatter';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { ICON_STROKE } from '@/app/shell/navItems';

interface Props {
  text: string;
  readOnly: boolean;
  onChange: (text: string) => void;
}

/** `llg_*` keys describe the mirror note and belong to the app. */
function isAppKey(key: string): boolean {
  return key.startsWith('llg_');
}

function scalar(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function display(value: unknown): string {
  if (Array.isArray(value)) return value.map((item: unknown) => scalar(item)).join(', ');
  if (value === null || value === undefined) return '';
  return scalar(value);
}

/** Turns the text of an input back into the type the value had. */
function parse(text: string, previous: unknown): unknown {
  if (Array.isArray(previous)) {
    return text
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
  }
  if (typeof previous === 'number' && text.trim() !== '' && Number.isFinite(Number(text)))
    return Number(text);
  if (typeof previous === 'boolean') return text.trim().toLowerCase() === 'true';
  return text;
}

/**
 * A compact, editable table of the note's frontmatter (like Obsidian Properties). Edits are
 * written back into the note text; the rest of the note is left alone.
 */
export function PropertiesPanel({ text, readOnly, onChange }: Props): ReactElement | null {
  const { t } = useTranslation('notes');
  const [open, setOpen] = useState(true);
  const [draftKey, setDraftKey] = useState('');
  const split = useMemo(() => splitFrontmatter(text), [text]);
  const entries = Object.entries(split.data);

  if (split.raw === null && readOnly) return null;
  if (split.invalid) {
    return (
      <p className="mx-auto w-full max-w-[760px] px-3 pb-2 text-[12px] text-warning">
        {t('editor.properties_invalid')}
      </p>
    );
  }

  const set = (key: string, value: unknown): void => {
    onChange(patchFrontmatter(text, { [key]: value }));
  };

  const add = (): void => {
    const key = draftKey.trim();
    if (key === '' || key in split.data) return;
    setDraftKey('');
    set(key, '');
  };

  return (
    <section aria-label={t('editor.properties')} className="mx-auto w-full max-w-[760px] px-3 pb-2">
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
        }}
        aria-expanded={open}
        className="flex items-center gap-1 text-[12px] font-medium text-text-muted hover:text-text"
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        {t('editor.properties')}
        {entries.length > 0 ? <span className="text-text-faint">· {entries.length}</span> : null}
      </button>
      {open ? (
        <div className="mt-1.5 rounded-lg border border-border bg-bg-sunken p-1.5">
          {entries.map(([key, value]) => {
            const locked = readOnly || isAppKey(key);
            return (
              <div key={key} className="flex items-center gap-2 py-0.5">
                <span
                  className="flex w-32 shrink-0 items-center gap-1 truncate text-[12px] text-text-muted"
                  title={key}
                >
                  {isAppKey(key) ? <Lock size={10} className="text-text-faint" /> : null}
                  {key}
                </span>
                {locked ? (
                  <span className="min-w-0 flex-1 truncate px-2 text-[12px] text-text-muted">
                    {display(value)}
                  </span>
                ) : (
                  <TextInput
                    key={`${key}:${display(value)}`}
                    defaultValue={display(value)}
                    aria-label={key}
                    onBlur={(event) => {
                      const next = parse(event.target.value, value);
                      if (JSON.stringify(next) !== JSON.stringify(value)) set(key, next);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                    }}
                    className="h-7 min-w-0 flex-1 text-[12px]"
                  />
                )}
                {locked ? null : (
                  <IconButton
                    size="sm"
                    label={t('editor.remove_property')}
                    icon={<X size={12} strokeWidth={ICON_STROKE} />}
                    onClick={() => {
                      onChange(patchFrontmatter(text, { [key]: undefined }));
                    }}
                  />
                )}
              </div>
            );
          })}
          {readOnly ? null : (
            <div className="flex items-center gap-2 pt-1">
              <TextInput
                value={draftKey}
                onChange={(event) => {
                  setDraftKey(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') add();
                }}
                placeholder={t('editor.add_property')}
                aria-label={t('editor.add_property')}
                className="h-7 w-44 text-[12px]"
              />
              <IconButton
                size="sm"
                label={t('editor.add_property')}
                icon={<Plus size={13} strokeWidth={ICON_STROKE} />}
                onClick={add}
                disabled={draftKey.trim() === ''}
              />
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
