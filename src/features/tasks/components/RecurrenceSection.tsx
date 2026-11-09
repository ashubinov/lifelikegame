import { Repeat } from 'lucide-react';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RECURRENCE_FREQS,
  recurrenceSchema,
  type Recurrence,
  type RecurrenceFreq,
  type RecurrenceInput,
} from '@/domain/recurrence';
import type { Task } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { toast } from '@/ui/toast/toastStore';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../settings/hooks';
import { recurrenceActions } from '../actions';
import { useTaskSeries } from '../hooks';
import { useToday } from '../useToday';
import { DateField } from './TaskFields';
import { useRuleLabel } from './useRuleLabel';

/** The "Repeat" block of a task's detail sheet (docs/features/today-and-tasks.md). */
export function RecurrenceSection({ task }: { task: Task }): ReactElement {
  const { t } = useTranslation(['tasks', 'common']);
  const series = useTaskSeries(task.id);
  const label = useRuleLabel();
  const [open, setOpen] = useState(false);

  const applyToFuture = (): void => {
    void recurrenceActions
      .update(task.id, {
        fields: {
          title: task.title,
          description: task.description,
          priority: task.priority,
          difficulty: task.difficulty,
          xpOverride: task.xpOverride,
          estimateMinutes: task.estimateMinutes,
          scheduledTime: task.scheduledTime,
          durationMinutes: task.durationMinutes,
          goalId: task.goalId,
          milestoneId: task.milestoneId,
          tags: task.tags,
        },
      })
      .then((result) => {
        if (result) toast.success(t('tasks:recurrence.applied'));
      });
  };

  if (series === undefined) return <div aria-busy="true" className="h-8" />;

  return (
    <div className="flex flex-col gap-2.5">
      {series ? (
        <>
          <p className="flex items-center gap-2 text-[13px] text-text">
            <Repeat
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-accent"
            />
            <span>{label(series.rule)}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                setOpen(true);
              }}
            >
              {t('tasks:recurrence.edit')}
            </Button>
            <Button size="sm" onClick={applyToFuture}>
              {t('tasks:recurrence.apply_future')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title={t('tasks:recurrence.stop_hint')}
              onClick={() => {
                void recurrenceActions.stop(task.id);
              }}
            >
              {t('tasks:recurrence.stop')}
            </Button>
          </div>
          <p className="text-[12px] text-text-faint">{t('tasks:recurrence.apply_future_hint')}</p>
        </>
      ) : (
        <>
          <p className="text-[13px] text-text-muted">{t('tasks:recurrence.none')}</p>
          <div>
            <Button
              size="sm"
              onClick={() => {
                setOpen(true);
              }}
            >
              <Repeat size={13} strokeWidth={1.75} aria-hidden="true" />
              {t('tasks:recurrence.make')}
            </Button>
          </div>
        </>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('tasks:recurrence.dialog.title')}
        showTitle
        className="w-[440px]"
      >
        {open ? (
          <RecurrenceForm
            task={task}
            current={series?.rule ?? null}
            onClose={() => {
              setOpen(false);
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function RecurrenceForm({
  task,
  current,
  onClose,
}: {
  task: Task;
  current: Recurrence | null;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['tasks', 'common']);
  const f = useFormatters();
  const weekStart = useSetting('general.week_start');
  const today = useToday();
  const anchor: LogicalDate = task.scheduledDate ?? today;

  const [freq, setFreq] = useState<RecurrenceFreq>(current?.freq ?? 'weekly');
  const [interval, setInterval] = useState(current?.interval ?? 1);
  const [weekdays, setWeekdays] = useState<number[]>(current?.byWeekday ?? []);
  const [monthDay, setMonthDay] = useState(current?.byMonthDay?.[0] ?? Number(anchor.slice(8, 10)));
  const [mode, setMode] = useState<Recurrence['mode']>(current?.mode ?? 'fixed');
  const [end, setEnd] = useState<'never' | 'until' | 'count'>(
    current?.until ? 'until' : current?.count ? 'count' : 'never',
  );
  const [until, setUntil] = useState<LogicalDate | null>(current?.until ?? null);
  const [count, setCount] = useState(current?.count ?? 10);
  const [busy, setBusy] = useState(false);

  const order = weekStart === 'sunday' ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];

  const build = (): RecurrenceInput => ({
    freq,
    interval,
    mode,
    byWeekday: freq === 'weekly' && mode === 'fixed' && weekdays.length > 0 ? weekdays : undefined,
    byMonthDay: freq === 'monthly' && mode === 'fixed' ? [monthDay] : undefined,
    until: end === 'until' && until ? until : undefined,
    count: end === 'count' ? count : undefined,
  });
  const valid = recurrenceSchema.safeParse(build()).success && !(end === 'until' && !until);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    const result = current
      ? await recurrenceActions.update(task.id, { rule: build() })
      : await recurrenceActions.make(task.id, build());
    setBusy(false);
    if (result) onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('tasks:recurrence.dialog.freq')}</span>
        <SegmentedControl
          aria-label={t('tasks:recurrence.dialog.freq')}
          value={freq}
          onValueChange={setFreq}
          options={RECURRENCE_FREQS.map((value) => ({
            value,
            label: t(`tasks:recurrence.freq.${value}`),
          }))}
        />
      </div>

      <label className="flex items-center gap-2 text-[13px] text-text-muted">
        {t('tasks:recurrence.dialog.interval')}
        <TextInput
          type="number"
          min={1}
          max={999}
          value={interval}
          aria-label={t('tasks:recurrence.dialog.interval')}
          onChange={(event) => {
            setInterval(Math.min(999, Math.max(1, Math.round(Number(event.target.value) || 1))));
          }}
          className="tabular w-20 text-right"
        />
        {t(`tasks:recurrence.unit.${freq}`, { count: interval })}
      </label>

      {freq === 'weekly' && mode === 'fixed' ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-text-muted">
            {t('tasks:recurrence.dialog.weekdays')}
          </span>
          <div
            className="flex gap-1"
            role="group"
            aria-label={t('tasks:recurrence.dialog.weekdays')}
          >
            {order.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={weekdays.includes(day)}
                onClick={() => {
                  setWeekdays((list) =>
                    list.includes(day) ? list.filter((d) => d !== day) : [...list, day],
                  );
                }}
                className={cn(
                  'h-8 min-w-9 rounded-md border px-2 text-[12px] transition-colors',
                  weekdays.includes(day)
                    ? 'border-transparent bg-accent text-text-on-accent'
                    : 'border-border text-text-muted hover:bg-bg-hover',
                )}
              >
                {f.capitalize(f.weekday(day, 'short'))}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {freq === 'monthly' && mode === 'fixed' ? (
        <label className="flex items-center gap-2 text-[13px] text-text-muted">
          {t('tasks:recurrence.dialog.month_day')}
          <TextInput
            type="number"
            min={1}
            max={31}
            value={monthDay}
            aria-label={t('tasks:recurrence.dialog.month_day')}
            onChange={(event) => {
              setMonthDay(Math.min(31, Math.max(1, Math.round(Number(event.target.value) || 1))));
            }}
            className="tabular w-20 text-right"
          />
        </label>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('tasks:recurrence.dialog.mode')}</span>
        <SegmentedControl
          aria-label={t('tasks:recurrence.dialog.mode')}
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'fixed', label: t('tasks:recurrence.dialog.mode_fixed') },
            { value: 'after_completion', label: t('tasks:recurrence.dialog.mode_after') },
          ]}
        />
        <p className="text-[12px] text-text-faint">
          {mode === 'fixed'
            ? t('tasks:recurrence.dialog.mode_fixed_hint')
            : t('tasks:recurrence.dialog.mode_after_hint')}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('tasks:recurrence.dialog.end')}</span>
        <SegmentedControl
          aria-label={t('tasks:recurrence.dialog.end')}
          value={end}
          onValueChange={setEnd}
          options={[
            { value: 'never', label: t('tasks:recurrence.dialog.end_never') },
            { value: 'until', label: t('tasks:recurrence.dialog.end_until') },
            { value: 'count', label: t('tasks:recurrence.dialog.end_count') },
          ]}
        />
        {end === 'until' ? (
          <DateField
            label={t('tasks:recurrence.dialog.end_until')}
            placeholder={t('tasks:detail.date_placeholder')}
            today={anchor}
            value={until}
            onChange={setUntil}
          />
        ) : null}
        {end === 'count' ? (
          <label className="flex items-center gap-2 text-[13px] text-text-muted">
            {t('tasks:recurrence.dialog.count_label')}
            <TextInput
              type="number"
              min={1}
              max={10000}
              value={count}
              aria-label={t('tasks:recurrence.dialog.count_label')}
              onChange={(event) => {
                setCount(Math.min(10000, Math.max(1, Math.round(Number(event.target.value) || 1))));
              }}
              className="tabular w-24 text-right"
            />
          </label>
        ) : null}
      </div>

      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid || busy}>
          {t('tasks:recurrence.dialog.save')}
        </Button>
      </div>
    </form>
  );
}
