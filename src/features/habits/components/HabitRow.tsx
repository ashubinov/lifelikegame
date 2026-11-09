import { Link } from '@tanstack/react-router';
import { GripVertical } from 'lucide-react';
import type { PointerEvent, ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { HabitView } from '@/domain/habits/view';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Chip } from '@/ui/Chip';
import { useFormatters } from '@/ui/useFormatters';
import { HabitCell } from './HabitCell';
import { HabitIcon } from './HabitIcon';
import { useScheduleLabel } from './useScheduleLabel';

/** Columns shared by the header and every row: name, 8 days, streak, best, 30-day rate. */
export const HABIT_GRID =
  'grid grid-cols-[minmax(190px,1fr)_repeat(8,32px)_68px_60px_56px] items-center gap-x-1';

export interface HabitRowDrag {
  dragging: boolean;
  dropBefore: boolean;
  offsetY: number;
  onGripPointerDown: (event: PointerEvent<HTMLElement>, id: string) => void;
  onGripPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onGripPointerEnd: (event: PointerEvent<HTMLElement>) => void;
}

interface HabitRowProps {
  view: HabitView;
  days: readonly LogicalDate[];
  today: LogicalDate;
  drag?: HabitRowDrag;
}

/** One habit in the week grid: name and schedule, the last eight days, streak and 30-day rate. */
export function HabitRow({ view, days, today, drag }: HabitRowProps): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const scheduleLabel = useScheduleLabel();
  const { habit, streak, rate30, week } = view;
  const unit = t(`units.${streak.unit}`);

  return (
    <div
      role="row"
      data-sortable-row=""
      data-sort-id={habit.id}
      style={drag?.dragging ? { transform: `translateY(${String(drag.offsetY)}px)` } : undefined}
      className={cn(
        HABIT_GRID,
        'group relative border-b border-border py-1.5',
        habit.archivedAt !== null && 'opacity-70',
        drag?.dragging && 'z-10 rounded-md bg-bg-elevated shadow-md',
        drag?.dropBefore &&
          'before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-accent',
      )}
    >
      <div role="cell" className="flex min-w-0 items-center gap-2 pr-2">
        {drag ? (
          <span
            role="presentation"
            onPointerDown={(event) => {
              drag.onGripPointerDown(event, habit.id);
            }}
            onPointerMove={drag.onGripPointerMove}
            onPointerUp={drag.onGripPointerEnd}
            onPointerCancel={drag.onGripPointerEnd}
            title={t('row.drag')}
            className="-ml-1 flex size-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-text-faint opacity-0 group-hover:opacity-100 hover:text-text-muted"
          >
            <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : null}
        <HabitIcon name={habit.icon} color={habit.color} size={28} />
        <div className="min-w-0">
          <Link
            to="/habits/$habitId"
            params={{ habitId: habit.id }}
            className="block truncate text-[14px] text-text hover:text-accent"
          >
            {habit.title}
          </Link>
          <p className="flex items-center gap-1.5 truncate text-[12px] text-text-muted">
            <span className="truncate">{scheduleLabel(habit.schedule)}</span>
            {week ? (
              <Chip tone={week.met ? 'success' : 'neutral'}>
                {t('row.week_progress', { done: week.done, target: week.target })}
              </Chip>
            ) : null}
          </p>
        </div>
      </div>

      {days.map((date) => (
        <div role="cell" key={date} className="flex justify-center">
          <HabitCell view={view} date={date} today={today} />
        </div>
      ))}

      <div role="cell" className="tabular text-right text-[13px] text-text">
        {streak.current > 0 ? (
          <>
            {f.number(streak.current)}
            <span className="ml-0.5 text-[11px] text-text-faint">{unit}</span>
          </>
        ) : (
          <span className="text-text-faint">—</span>
        )}
      </div>
      <div role="cell" className="tabular text-right text-[13px] text-text-muted">
        {streak.best > 0 ? f.number(streak.best) : <span className="text-text-faint">—</span>}
      </div>
      <div role="cell" className="tabular text-right text-[13px] text-text-muted">
        {rate30.rate === null ? (
          <span className="text-text-faint">—</span>
        ) : (
          `${String(Math.round(rate30.rate * 100))}%`
        )}
      </div>
    </div>
  );
}
