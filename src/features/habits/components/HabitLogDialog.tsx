import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { canLogOn } from '@/domain/habits/logs';
import { isScheduledOn } from '@/domain/habits/schedule';
import { isCountable } from '@/domain/habits/types';
import type { LogicalDate } from '@/domain/time';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput, Textarea } from '@/ui/Input';
import { useSetting } from '../../settings/hooks';
import { DateField } from '../../tasks/components/TaskFields';
import { useToday } from '../../tasks/useToday';
import { habitActions } from '../actions';
import { useHabitView } from '../hooks';
import { useHabitsUi } from '../store';

/** "Log a day": pick any day in the backfill window, an amount, a note — or skip / clear it. */
export function HabitLogDialog(): ReactElement {
  const target = useHabitsUi((state) => state.logDialog);
  const close = useHabitsUi((state) => state.closeLogDialog);
  const { t } = useTranslation('habits');
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t('log_dialog.title')}
      showTitle
      className="w-[420px]"
    >
      {target ? (
        <LogForm habitId={target.habitId} initialDate={target.date} onClose={close} />
      ) : null}
    </Dialog>
  );
}

function LogForm({
  habitId,
  initialDate,
  onClose,
}: {
  habitId: string;
  initialDate: LogicalDate;
  onClose: () => void;
}): ReactElement | null {
  const { t } = useTranslation(['habits', 'common']);
  const today = useToday();
  const backfill = useSetting('habits.backfill_days');
  const view = useHabitView(habitId);
  const [date, setDate] = useState<LogicalDate>(initialDate);
  const existing = view?.logs.get(date);
  const [value, setValue] = useState(
    String(
      existing && existing.status !== 'skipped' ? existing.value : (view?.habit.targetValue ?? 1),
    ),
  );
  const [note, setNote] = useState(existing?.note ?? '');
  const [busy, setBusy] = useState(false);

  if (!view) return null;
  const { habit } = view;
  const allowed =
    canLogOn(date, today, backfill) && isScheduledOn(habit, date) && existing?.status !== 'frozen';
  const amount = Math.max(0, Number(value.replace(',', '.')) || 0);

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    await action();
    setBusy(false);
    onClose();
  };

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (!allowed || busy) return;
    void run(() =>
      habitActions.log(habit.id, date, {
        value: isCountable(habit.kind) ? amount : undefined,
        note: note.trim() === '' ? null : note,
      }),
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5">
      <p className="-mt-1 truncate text-[13px] text-text-muted">{habit.title}</p>
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-text-muted">{t('habits:log_dialog.date')}</span>
        <DateField
          label={t('habits:log_dialog.date')}
          placeholder={t('habits:form.date_placeholder')}
          today={today}
          value={date}
          onChange={(next) => {
            setDate(next ?? today);
          }}
        />
      </label>
      {!allowed ? (
        <p role="alert" className="text-[12px] text-warning">
          {t('habits:log_dialog.not_allowed', { days: backfill })}
        </p>
      ) : null}
      {isCountable(habit.kind) ? (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">
            {t('habits:log_dialog.amount', { unit: t(`habits:unit.${habit.kind}`) })}
          </span>
          <TextInput
            inputMode="decimal"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
            className="tabular w-28 text-right"
          />
        </label>
      ) : null}
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-text-muted">{t('habits:log_dialog.note')}</span>
        <Textarea
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
          rows={3}
          placeholder={t('habits:log_dialog.note_placeholder')}
        />
      </label>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          <Button
            variant="ghost"
            disabled={!allowed || busy}
            onClick={() => {
              void run(() => habitActions.log(habit.id, date, { skip: true }));
            }}
          >
            {t('habits:stepper.skip')}
          </Button>
          <Button
            variant="ghost"
            disabled={!existing || existing.status === 'frozen' || busy}
            onClick={() => {
              void run(() => habitActions.clear(habit.id, date));
            }}
          >
            {t('habits:stepper.clear')}
          </Button>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button variant="primary" type="submit" disabled={!allowed || busy}>
            {t('habits:log_dialog.save')}
          </Button>
        </div>
      </div>
    </form>
  );
}
