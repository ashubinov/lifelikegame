import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { useFormatters } from '@/ui/useFormatters';
import { useToday } from '../../tasks/useToday';
import { habitActions } from '../actions';
import { useGoalHabits } from '../hooks';
import { useHabitsUi } from '../store';
import { HabitFormDialog } from './HabitFormDialog';
import { HabitIcon } from './HabitIcon';

/** The "Habits" tab of a goal: its habits with today's tick and the streak. */
export function GoalHabitsTab({ goalId }: { goalId: string }): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const today = useToday();
  const habits = useGoalHabits(goalId);
  const openCreate = useHabitsUi((state) => state.openCreate);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[12px] font-medium tracking-wider text-text-faint uppercase">
          {t('goal_tab.title')}
        </h3>
        <Button
          size="sm"
          onClick={() => {
            openCreate(goalId);
          }}
        >
          <Plus size={13} strokeWidth={2} aria-hidden="true" />
          {t('goal_tab.add')}
        </Button>
      </div>

      {habits.length === 0 ? (
        <EmptyState title={t('goal_tab.empty_title')} hint={t('goal_tab.empty_hint')} />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-bg-elevated">
          {habits.map((view) => {
            const { habit, streak } = view;
            const finished = view.todayLog?.status === 'done';
            return (
              <li key={habit.id} className="flex items-center gap-3 px-3 py-2.5">
                <Checkbox
                  checked={finished}
                  disabled={!view.dueToday && !view.todayLog}
                  label={t(finished ? 'today.undo' : 'today.complete', { habit: habit.title })}
                  onCheckedChange={() => {
                    void habitActions.toggle(habit.id, today);
                  }}
                />
                <HabitIcon name={habit.icon} color={habit.color} size={24} />
                <Link
                  to="/habits/$habitId"
                  params={{ habitId: habit.id }}
                  className="min-w-0 flex-1 truncate text-[14px] text-text hover:text-accent"
                >
                  {habit.title}
                </Link>
                {streak.current > 0 ? (
                  <Chip title={t('goal_tab.streak')}>
                    {f.number(streak.current)} {t(`units.${streak.unit}`)}
                  </Chip>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <HabitFormDialog />
    </div>
  );
}
