import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSetting } from '@/features/settings/hooks';
import type { LogicalDate } from '@/domain/time';
import {
  capitalize,
  formatClock,
  formatDayHeader,
  formatLongDate,
  formatNumber,
  formatShortDate,
  formatTimestampDate,
  formatWeekdayShort,
  formatWithPattern,
  relativeDayLabel,
  weekdayName,
} from '@/lib/dateFormat';

export interface Formatters {
  locale: string;
  number: (value: number) => string;
  dayHeader: (date: LogicalDate) => string;
  /** "сегодня" / "завтра" / "пт, 13 нояб." */
  relativeDay: (date: LogicalDate, today: LogicalDate) => string;
  longDate: (date: LogicalDate) => string;
  /** "пн" */
  weekdayShort: (date: LogicalDate) => string;
  /** "7 нояб." */
  shortDate: (date: LogicalDate) => string;
  /** Name of an ISO weekday (Monday = 1). */
  weekday: (isoWeekday: number, style?: 'short' | 'long') => string;
  /** The date as the user wants to see it (`general.date_format`). */
  patternDate: (date: LogicalDate) => string;
  clock: (time: string) => string;
  /** "1 ч 30 мин" */
  duration: (minutes: number) => string;
  timestampDate: (iso: string) => string;
  capitalize: (text: string) => string;
}

/** Locale- and settings-aware formatting helpers for components. */
export function useFormatters(): Formatters {
  const { t, i18n } = useTranslation('tasks');
  const datePattern = useSetting('general.date_format');
  const timeStyle = useSetting('general.time_format');
  const locale = i18n.language;

  return useMemo<Formatters>(
    () => ({
      locale,
      number: (value) => formatNumber(value, locale),
      dayHeader: (date) => formatDayHeader(date, locale),
      relativeDay: (date, today) => relativeDayLabel(date, today, locale),
      longDate: (date) => formatLongDate(date, locale),
      weekdayShort: (date) => formatWeekdayShort(date, locale),
      shortDate: (date) => formatShortDate(date, locale),
      weekday: (isoWeekday, style = 'short') => weekdayName(isoWeekday, locale, style),
      patternDate: (date) => formatWithPattern(date, datePattern),
      clock: (time) => formatClock(time, timeStyle, locale),
      duration: (minutes) => {
        const h = Math.floor(minutes / 60);
        const m = Math.round(minutes % 60);
        if (h === 0) return t('duration.m', { m });
        if (m === 0) return t('duration.h', { h });
        return t('duration.hm', { h, m });
      },
      timestampDate: (iso) => formatTimestampDate(iso, locale),
      capitalize,
    }),
    [locale, datePattern, timeStyle, t],
  );
}
