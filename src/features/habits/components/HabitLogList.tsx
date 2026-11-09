import { Pencil } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { isCountable } from '@/domain/habits/types';
import type { HabitView } from '@/domain/habits/view';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { useFormatters } from '@/ui/useFormatters';
import { habitActions } from '../actions';
import { useHabitsUi } from '../store';
import { CellMark } from './HabitCell';

const SHOWN = 30;

/** The latest logs, newest first, with an inline note for each (habits.md "notes per log entry"). */
export function HabitLogList({ view }: { view: HabitView }): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const openLogDialog = useHabitsUi((state) => state.openLogDialog);
  const { habit } = view;

  const logs = [...view.logs.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, SHOWN);

  if (logs.length === 0) {
    return <p className="py-4 text-[13px] text-text-muted">{t('detail.no_logs')}</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {logs.map((log) => (
        <li key={log.id} className="flex items-center gap-3 py-2">
          <CellMark
            state={log.status}
            fill={Math.min(log.value / habit.targetValue, 1)}
            size={20}
          />
          <span className="w-36 shrink-0 text-[13px] text-text">{f.longDate(log.date)}</span>
          <span className="tabular w-20 shrink-0 text-[13px] text-text-muted">
            {isCountable(habit.kind) && (log.status === 'done' || log.status === 'partial')
              ? `${f.number(log.value)} ${t(`unit.${habit.kind}`)}`
              : t(`cell.state.${log.status}`)}
          </span>
          <NoteField
            key={`${log.id}:${log.note ?? ''}`}
            note={log.note}
            disabled={log.status === 'frozen'}
            onCommit={(note) => {
              void habitActions.setNote(habit.id, log.date, note);
            }}
          />
          {log.status !== 'frozen' ? (
            <IconButton
              label={t('detail.edit_log')}
              icon={<Pencil size={14} strokeWidth={1.75} />}
              onClick={() => {
                openLogDialog(habit.id, log.date);
              }}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function NoteField({
  note,
  disabled,
  onCommit,
}: {
  note: string | null;
  disabled: boolean;
  onCommit: (note: string | null) => void;
}): ReactElement {
  const { t } = useTranslation('habits');
  const [draft, setDraft] = useState(note ?? '');
  return (
    <TextInput
      value={draft}
      disabled={disabled}
      aria-label={t('detail.note')}
      placeholder={t('detail.note_placeholder')}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={() => {
        const next = draft.trim() === '' ? null : draft;
        if (next !== note) onCommit(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      className="h-7 min-w-0 flex-1 border-transparent bg-transparent text-[12px] hover:border-border"
    />
  );
}
