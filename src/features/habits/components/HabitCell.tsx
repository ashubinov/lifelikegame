import { Check, Minus, Plus, Shield, SkipForward } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { canLogOn } from '@/domain/habits/logs';
import { isScheduledOn } from '@/domain/habits/schedule';
import { cellState, type CellState } from '@/domain/habits/stats';
import { isCountable } from '@/domain/habits/types';
import type { HabitView } from '@/domain/habits/view';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../settings/hooks';
import { habitActions } from '../actions';

/** The round mark of one day: empty, filled, half, shield, skipped or a faint dash. */
export function CellMark({
  state,
  fill,
  size = 24,
}: {
  state: CellState;
  /** 0..1 share of the target for a partial log. */
  fill?: number;
  size?: number;
}): ReactElement {
  const base = 'inline-flex shrink-0 items-center justify-center rounded-full';
  const style = { width: size, height: size };
  switch (state) {
    case 'done':
      return (
        <span style={style} className={cn(base, 'bg-accent text-text-on-accent')}>
          <Check size={Math.round(size * 0.6)} strokeWidth={2.25} aria-hidden="true" />
        </span>
      );
    case 'partial': {
      const percent = Math.round(Math.min(Math.max(fill ?? 0.5, 0.1), 0.9) * 100);
      return (
        <span
          style={{
            ...style,
            background: `linear-gradient(90deg, var(--accent) ${String(percent)}%, transparent ${String(percent)}%)`,
          }}
          className={cn(base, 'border border-accent')}
        />
      );
    }
    case 'frozen':
      return (
        <span style={style} className={cn(base, 'border border-border-strong text-info')}>
          <Shield size={Math.round(size * 0.55)} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    case 'skipped':
      return (
        <span
          style={style}
          className={cn(base, 'border border-dashed border-border-strong text-text-faint')}
        >
          <SkipForward size={Math.round(size * 0.5)} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    case 'unscheduled':
      return (
        <span style={style} className={cn(base, 'text-text-faint')}>
          <Minus size={Math.round(size * 0.5)} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    case 'empty':
      return <span style={style} className={cn(base, 'border border-border-strong')} />;
  }
}

interface HabitCellProps {
  view: HabitView;
  date: LogicalDate;
  today: LogicalDate;
}

/** One day of one habit in the week grid: a click ticks it, a counted habit opens a stepper. */
export function HabitCell({ view, date, today }: HabitCellProps): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const backfill = useSetting('habits.backfill_days');
  const [open, setOpen] = useState(false);
  const { habit } = view;

  const scheduled = isScheduledOn(habit, date);
  const state = cellState(view.logs, date, scheduled);
  const log = view.logs.get(date);
  const interactive =
    scheduled && habit.archivedAt === null && canLogOn(date, today, backfill) && state !== 'frozen';
  const fill = log ? Math.min(log.value / habit.targetValue, 1) : 0;

  const label = t('cell.label', {
    habit: habit.title,
    date: f.longDate(date),
    state: t(`cell.state.${state}`),
  });
  const mark = <CellMark state={state} fill={fill} />;
  const button = cn(
    'inline-flex size-8 items-center justify-center rounded-md transition-colors duration-(--motion-fast) ease-app',
    interactive ? 'hover:bg-bg-hover' : 'cursor-default',
    !interactive && state === 'empty' && 'opacity-40',
  );

  if (!interactive) {
    return (
      <span role="img" aria-label={label} className={button}>
        {mark}
      </span>
    );
  }

  if (!isCountable(habit.kind)) {
    return (
      <button
        type="button"
        aria-label={label}
        aria-pressed={state === 'done'}
        className={button}
        onClick={() => {
          void habitActions.toggle(habit.id, date);
        }}
      >
        {mark}
      </button>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className={button}>
          {mark}
        </button>
      </PopoverTrigger>
      <PopoverContent align="center">
        <HabitStepper
          view={view}
          date={date}
          onClose={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The quick editor of a count / duration day: − / + around the value, fill, skip, clear. */
export function HabitStepper({
  view,
  date,
  onClose,
}: {
  view: HabitView;
  date: LogicalDate;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const { habit } = view;
  const log = view.logs.get(date);
  const value = log && (log.status === 'done' || log.status === 'partial') ? log.value : 0;
  const step = habit.kind === 'duration' ? 5 : 1;
  const unit = t(`unit.${habit.kind}`);

  return (
    <div
      className="flex w-60 flex-col gap-3"
      role="group"
      aria-label={t('stepper.title', { habit: habit.title })}
    >
      <p className="truncate text-[12px] text-text-muted">{f.longDate(date)}</p>
      <div className="flex items-center justify-between gap-2">
        <IconButton
          label={t('stepper.minus')}
          disabled={value <= 0}
          icon={<Minus size={15} strokeWidth={1.75} />}
          onClick={() => {
            void habitActions.add(habit.id, date, -step);
          }}
        />
        <span className="tabular text-center text-[20px] text-text" aria-live="polite">
          {f.number(value)}
          <span className="ml-1 text-[12px] text-text-muted">
            / {f.number(habit.targetValue)} {unit}
          </span>
        </span>
        <IconButton
          label={t('stepper.plus')}
          icon={<Plus size={15} strokeWidth={1.75} />}
          onClick={() => {
            void habitActions.add(habit.id, date, step);
          }}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            void habitActions.log(habit.id, date, { value: habit.targetValue });
            onClose();
          }}
        >
          {t('stepper.fill')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void habitActions.log(habit.id, date, { skip: true });
            onClose();
          }}
        >
          {t('stepper.skip')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!log}
          onClick={() => {
            void habitActions.clear(habit.id, date);
            onClose();
          }}
        >
          {t('stepper.clear')}
        </Button>
      </div>
    </div>
  );
}
