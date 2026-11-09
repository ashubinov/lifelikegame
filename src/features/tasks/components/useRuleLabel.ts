import { useTranslation } from 'react-i18next';
import type { Recurrence } from '@/domain/recurrence';
import { useFormatters } from '@/ui/useFormatters';

/** "Каждые 2 недели: пн, ср · до 01.12.2026" — a rule in words. */
export function useRuleLabel(): (rule: Recurrence) => string {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  return (rule) => {
    const key = rule.freq;
    let base: string =
      rule.interval === 1
        ? t(`recurrence.summary.${key}`)
        : t('recurrence.summary.every', {
            count: rule.interval,
            unit: t(`recurrence.unit.${key}`, { count: rule.interval }),
          });
    if (rule.freq === 'weekly' && rule.byWeekday && rule.mode === 'fixed') {
      base = t('recurrence.summary.weekdays', {
        base,
        days: rule.byWeekday.map((day) => f.weekday(day, 'short')).join(', '),
      });
    }
    if (rule.freq === 'monthly' && rule.byMonthDay?.length === 1 && rule.mode === 'fixed') {
      base = t('recurrence.summary.month_day', { base, day: rule.byMonthDay[0] });
    }
    const parts = [
      rule.mode === 'after_completion'
        ? `${t('recurrence.summary.after')}: ${base.toLowerCase()}`
        : base,
    ];
    if (rule.until) parts.push(t('recurrence.summary.until', { date: f.patternDate(rule.until) }));
    if (rule.count) parts.push(t('recurrence.summary.total', { count: rule.count }));
    return parts.join(' · ');
  };
}
