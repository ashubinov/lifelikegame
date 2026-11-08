import { Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { parseQuickAdd, type QuickAddToken } from '@/domain/parse/quickAdd';
import { useFormatters } from '@/ui/useFormatters';
import { Chip } from '@/ui/Chip';
import { Kbd } from '@/ui/Kbd';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';
import { useToday } from '../useToday';

interface QuickAddBarProps {
  /** Which date a task without one gets. Today uses the `tasks.quick_add_default_date` setting. */
  dateRule: 'setting' | 'none';
}

const TONE_BY_KIND = {
  date: 'accent',
  time: 'accent',
  duration: 'neutral',
  due: 'warning',
  difficulty: 'neutral',
  priority: 'neutral',
  goal: 'neutral',
  skill: 'neutral',
  tag: 'neutral',
} as const satisfies Record<QuickAddToken['kind'], string>;

/**
 * The always-available "type a task" line (docs/features/today-and-tasks.md "Quick add").
 * Recognised words ("завтра", "в 18:00", "1ч", "!3", "#тег") are shown as chips under the
 * input while typing; a chip's × leaves its text in the title.
 */
export function QuickAddBar({ dateRule }: QuickAddBarProps): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const defaultDateSetting = useSetting('tasks.quick_add_default_date');
  const focusTick = useTasksUi((state) => state.quickAddFocusTick);

  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (focusTick > 0) inputRef.current?.focus();
  }, [focusTick]);

  // Goals and skills arrive in M2 / M4: until then `@goal` and `^skill` stay in the title.
  const parsed = useMemo(
    () =>
      parseQuickAdd(text, {
        today,
        weekStart,
        links: { goals: false, skills: false },
        ignore: ignored,
      }),
    [text, today, weekStart, ignored],
  );

  const label = (token: QuickAddToken): string => {
    const value = token.value;
    switch (token.kind) {
      case 'date':
        return f.capitalize(f.relativeDay(String(value), today));
      case 'time':
        return f.clock(String(value));
      case 'duration':
        return f.duration(Number(value));
      case 'due':
        return t('quick_add.due_prefix', { date: f.relativeDay(String(value), today) });
      case 'difficulty':
        return t(`difficulty.${String(value) as 'easy'}`);
      case 'priority':
        return t(`priority.p${String(value) as '1'}`);
      case 'tag':
        return `#${String(value)}`;
      default:
        return token.raw;
    }
  };

  const canAdd = parsed.title.length > 0;

  const submit = async (keepOpen: boolean): Promise<void> => {
    if (!canAdd) return;
    const useDefault = dateRule === 'setting' && defaultDateSetting === 'today';
    const created = await taskActions.createFromQuickAdd(
      parsed,
      { defaultDate: useDefault ? today : null },
      today,
    );
    if (!created) return;
    // Shift+Enter keeps the recognised words, so the next task starts with the same chips.
    setText(keepOpen ? `${parsed.tokens.map((token) => token.raw).join(' ')} `.trimStart() : '');
    if (!keepOpen) setIgnored(new Set());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit(event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (text) {
        setText('');
        setIgnored(new Set());
      } else {
        event.currentTarget.blur();
      }
    }
  };

  return (
    <div className="mb-5">
      <div className="flex items-center gap-2 rounded-lg border border-border bg-bg-elevated px-3 transition-colors focus-within:border-accent">
        <Plus
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-text-faint"
        />
        <input
          ref={inputRef}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={onKeyDown}
          aria-label={t('quick_add.label')}
          placeholder={t('quick_add.placeholder')}
          className="h-11 min-w-0 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-text-faint"
        />
        {canAdd ? (
          <button
            type="button"
            onClick={() => {
              void submit(false);
            }}
            className="flex h-7 shrink-0 items-center gap-2 rounded-md bg-accent px-2.5 text-[12px] text-text-on-accent transition-colors hover:bg-accent-hover"
          >
            {t('quick_add.add')}
            <Kbd className="border-transparent bg-transparent text-text-on-accent/80">↵</Kbd>
          </button>
        ) : null}
      </div>

      {parsed.tokens.length > 0 ? (
        <ul
          aria-label={t('quick_add.recognized')}
          className="mt-2 flex flex-wrap items-center gap-1.5 px-1"
        >
          {parsed.tokens.map((token) => (
            <li key={`${token.start}-${token.raw}`}>
              <Chip tone={TONE_BY_KIND[token.kind]} className="h-6 gap-1.5 pr-1 pl-2 text-[12px]">
                {label(token)}
                <button
                  type="button"
                  aria-label={t('quick_add.dismiss_token', { text: token.raw })}
                  onClick={() => {
                    setIgnored((previous) => new Set(previous).add(token.raw.toLowerCase()));
                    // The chip (and this button) disappears: keep the user typing.
                    inputRef.current?.focus();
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

      {text ? <p className="mt-2 px-1 text-[12px] text-text-faint">{t('quick_add.hint')}</p> : null}
    </div>
  );
}
