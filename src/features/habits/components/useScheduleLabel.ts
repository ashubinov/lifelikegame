import { useTranslation } from 'react-i18next';
import type { HabitSchedule } from '@/domain/habits/types';
import { useFormatters } from '@/ui/useFormatters';

/**
 * A function that turns a schedule into the short summary shown on a habit's row:
 * "Каждый день", "Пн, Ср, Пт", "3 раза в неделю", "Каждые 2 дня".
 */
export function useScheduleLabel(): (schedule: HabitSchedule) => string {
  const { t } = useTranslation('habits');
  const f = useFormatters();

  return (schedule) => {
    switch (schedule.type) {
      case 'daily':
        return t('schedule.daily');
      case 'weekdays': {
        const days = schedule.days;
        if (days.length === 7) return t('schedule.daily');
        if (days.join() === '1,2,3,4,5') return t('schedule.workdays');
        if (days.join() === '6,7') return t('schedule.weekend');
        return days.map((day) => f.capitalize(f.weekday(day, 'short'))).join(', ');
      }
      case 'times_per_week':
        return t('schedule.times_per_week', { count: schedule.n });
      case 'every_n_days':
        return t('schedule.every_n_days', { count: schedule.n });
    }
  };
}
