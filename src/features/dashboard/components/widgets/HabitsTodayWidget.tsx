import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { HabitsChecklist } from '../../../habits/components/HabitsToday';
import { useHabitsDueToday } from '../../../habits/hooks';
import { WidgetEmpty, WidgetLoading } from './parts';

/** Today's habits as a checklist (the same rows as on the Today screen). */
export function HabitsTodayWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const habits = useHabitsDueToday();
  if (!habits) return <WidgetLoading />;
  if (habits.length === 0) {
    return (
      <WidgetEmpty text={t('habits_today.empty')}>
        <Link to="/habits" className="text-[13px] text-accent hover:underline">
          {t('habits_today.open')}
        </Link>
      </WidgetEmpty>
    );
  }
  const done = habits.filter((view) => view.doneToday).length;
  return (
    <div>
      <p className="tabular mb-1 px-1 text-[12px] text-text-faint">
        {t('habits_today.progress', { done, total: habits.length })}
      </p>
      <HabitsChecklist habits={habits} />
    </div>
  );
}
