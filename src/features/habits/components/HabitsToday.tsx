import { Link } from '@tanstack/react-router';
import { Minus, Plus } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { isCountable } from '@/domain/habits/types';
import type { HabitView } from '@/domain/habits/view';
import { Checkbox } from '@/ui/Checkbox';
import { Chip } from '@/ui/Chip';
import { IconButton } from '@/ui/IconButton';
import { useFormatters } from '@/ui/useFormatters';
import { TaskSection } from '../../tasks/components/TaskSection';
import { useToday } from '../../tasks/useToday';
import { habitActions } from '../actions';
import { useHabitsDueToday } from '../hooks';
import { HabitIcon } from './HabitIcon';

/** "Привычки на сегодня": a compact checklist; count / duration habits get a stepper. */
export function HabitsToday(): ReactElement | null {
  const { t } = useTranslation('habits');
  const habits = useHabitsDueToday();
  if (!habits || habits.length === 0) return null;
  const done = habits.filter((view) => view.doneToday).length;

  return (
    <TaskSection title={t('today.title')} count={habits.length - done}>
      <HabitsChecklist habits={habits} />
    </TaskSection>
  );
}

/** The checkable rows themselves; the dashboard's habits widget shows the same list. */
export function HabitsChecklist({ habits }: { habits: readonly HabitView[] }): ReactElement {
  const { t } = useTranslation('habits');
  return (
    <ul aria-label={t('today.title')} className="flex flex-col">
      {habits.map((view) => (
        <HabitCheckRow key={view.habit.id} view={view} />
      ))}
    </ul>
  );
}

function HabitCheckRow({ view }: { view: HabitView }): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const today = useToday();
  const { habit, todayLog, streak, week } = view;
  const counted = isCountable(habit.kind);
  const value =
    todayLog && (todayLog.status === 'done' || todayLog.status === 'partial') ? todayLog.value : 0;
  const step = habit.kind === 'duration' ? 5 : 1;
  const finished = todayLog?.status === 'done';
  const skipped = todayLog?.status === 'skipped';

  return (
    <li className="group flex min-h-9 items-center gap-3 rounded-md px-1 py-1 hover:bg-bg-hover">
      <Checkbox
        checked={finished}
        label={t(finished ? 'today.undo' : 'today.complete', { habit: habit.title })}
        onCheckedChange={() => {
          void (counted && !finished
            ? habitActions.log(habit.id, today, { value: habit.targetValue })
            : habitActions.toggle(habit.id, today));
        }}
      />
      <HabitIcon name={habit.icon} color={habit.color} size={22} />
      <Link
        to="/habits/$habitId"
        params={{ habitId: habit.id }}
        className={
          'min-w-0 flex-1 truncate text-[14px] hover:text-accent ' +
          (finished || skipped ? 'text-text-faint line-through' : 'text-text')
        }
      >
        {habit.title}
      </Link>
      {week ? (
        <Chip tone={week.met ? 'success' : 'neutral'}>
          {t('row.week_progress', { done: week.done, target: week.target })}
        </Chip>
      ) : null}
      {streak.current > 0 ? (
        <Chip title={t('today.streak_hint')}>
          {f.number(streak.current)} {t(`units.${streak.unit}`)}
        </Chip>
      ) : null}
      {counted ? (
        <span className="flex items-center gap-1" role="group" aria-label={habit.title}>
          <IconButton
            size="sm"
            label={t('stepper.minus')}
            disabled={value <= 0}
            icon={<Minus size={13} strokeWidth={1.75} />}
            onClick={() => {
              void habitActions.add(habit.id, today, -step);
            }}
          />
          <span className="tabular min-w-16 text-center text-[12px] text-text-muted">
            {f.number(value)} / {f.number(habit.targetValue)} {t(`unit.${habit.kind}`)}
          </span>
          <IconButton
            size="sm"
            label={t('stepper.plus')}
            icon={<Plus size={13} strokeWidth={1.75} />}
            onClick={() => {
              void habitActions.add(habit.id, today, step);
            }}
          />
        </span>
      ) : null}
    </li>
  );
}
