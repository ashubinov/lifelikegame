import { Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { activeMention, goalSlug, matchGoals, resolveGoal } from '@/domain/goals/match';
import { parseQuickAdd, type QuickAddToken } from '@/domain/parse/quickAdd';
import { cn } from '@/lib/cn';
import { useFormatters } from '@/ui/useFormatters';
import { Chip } from '@/ui/Chip';
import { Kbd } from '@/ui/Kbd';
import { useLinkableGoals } from '../../goals/hooks';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';
import { useToday } from '../useToday';

interface QuickAddBarProps {
  /** Which date a task without one gets. Today uses the `tasks.quick_add_default_date` setting. */
  dateRule: 'setting' | 'none';
  /**
   * Pins every new task to this goal (the goal page's bar). `@goal` is then not parsed: the
   * goal is fixed, and the bar says so.
   */
  goalId?: string;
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
export function QuickAddBar({ dateRule, goalId: pinnedGoalId }: QuickAddBarProps): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const defaultDateSetting = useSetting('tasks.quick_add_default_date');
  const focusTick = useTasksUi((state) => state.quickAddFocusTick);

  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  // Esc closes the goal suggestions until the text changes again.
  const [suggestionsHidden, setSuggestionsHidden] = useState(false);
  const goals = useLinkableGoals();
  const pinnedGoal = pinnedGoalId ? goals.find((goal) => goal.id === pinnedGoalId) : undefined;

  useEffect(() => {
    if (focusTick > 0) inputRef.current?.focus();
  }, [focusTick]);

  // `@goal` is recognised only when it names a real goal; otherwise the word stays in the title.
  // Skills arrive in M4: `^skill` stays in the title until then.
  const parsed = useMemo(() => {
    const context = {
      today,
      weekStart,
      links: { goals: pinnedGoalId === undefined, skills: false },
    };
    const first = parseQuickAdd(text, { ...context, ignore: ignored });
    const goalToken = first.tokens.find((token) => token.kind === 'goal');
    if (goalToken && first.goalQuery !== null && !resolveGoal(first.goalQuery, goals)) {
      return parseQuickAdd(text, {
        ...context,
        ignore: new Set([...ignored, goalToken.raw.toLowerCase()]),
      });
    }
    return first;
  }, [text, today, weekStart, ignored, goals, pinnedGoalId]);

  const linkedGoal =
    pinnedGoal ?? (parsed.goalQuery === null ? undefined : resolveGoal(parsed.goalQuery, goals));

  const mention = pinnedGoalId === undefined ? activeMention(text, caret) : null;
  const suggestions = useMemo(
    () => (mention ? matchGoals(mention.query, goals, 6).map((match) => match.goal) : []),
    [mention, goals],
  );
  const showSuggestions = mention !== null && suggestions.length > 0 && !suggestionsHidden;

  const pickGoal = (goal: { title: string }): void => {
    if (!mention) return;
    const inserted = `@${goalSlug(goal.title)} `;
    const next = text.slice(0, mention.start) + inserted + text.slice(mention.end).trimStart();
    const position = mention.start + inserted.length;
    setText(next);
    setCaret(position);
    setHighlight(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(position, position);
    });
  };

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
      case 'goal':
        return linkedGoal ? `@${linkedGoal.title}` : token.raw;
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
      { defaultDate: useDefault ? today : null, goalId: linkedGoal?.id ?? null },
      today,
    );
    if (!created) return;
    // Shift+Enter keeps the recognised words, so the next task starts with the same chips.
    setText(keepOpen ? `${parsed.tokens.map((token) => token.raw).join(' ')} `.trimStart() : '');
    if (!keepOpen) setIgnored(new Set());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (showSuggestions) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight((current) => (current + step + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const goal = suggestions[Math.min(highlight, suggestions.length - 1)];
        if (goal) {
          event.preventDefault();
          pickGoal(goal);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSuggestionsHidden(true);
        return;
      }
    }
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
    <div className="relative mb-5">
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
            setCaret(event.target.selectionStart ?? event.target.value.length);
            setHighlight(0);
            setSuggestionsHidden(false);
          }}
          onKeyDown={onKeyDown}
          // The caret moves without the text changing (arrows, clicks): keep the mention in sync.
          onKeyUp={(event) => {
            setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
          }}
          onClick={(event) => {
            setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
          }}
          role="combobox"
          aria-expanded={showSuggestions}
          aria-controls={showSuggestions ? 'goal-suggestions' : undefined}
          aria-autocomplete="list"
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

      {showSuggestions ? (
        <ul
          id="goal-suggestions"
          role="listbox"
          aria-label={t('quick_add.goal_suggestions')}
          className="absolute top-12 right-0 left-0 z-20 overflow-hidden rounded-lg border border-border bg-bg-overlay p-1 shadow-lg"
        >
          {suggestions.map((goal, index) => (
            <li
              key={goal.id}
              role="option"
              aria-selected={index === highlight}
              // Keep the input focused: a click picks the goal without blurring the field.
              onMouseDown={(event) => {
                event.preventDefault();
                pickGoal(goal);
              }}
              onMouseEnter={() => {
                setHighlight(index);
              }}
              className={cn(
                'flex h-8 cursor-default items-center gap-2.5 rounded-md px-2.5 text-[13px] text-text-muted',
                index === highlight && 'bg-bg-active text-text',
              )}
            >
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-accent"
                style={goal.color ? { backgroundColor: goal.color } : undefined}
              />
              <span className="truncate">{goal.title}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {pinnedGoal ? (
        <p className="mt-2 px-1 text-[12px] text-text-muted">
          {t('quick_add.pinned_goal', { title: pinnedGoal.title })}
        </p>
      ) : null}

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
