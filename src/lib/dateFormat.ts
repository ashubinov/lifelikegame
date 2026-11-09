/**
 * Locale-aware text for logical dates and numbers. Pure `Intl` wrappers; logical dates are
 * calendar days, so they are formatted as UTC midnight and never shift with the time zone.
 */
import { format as formatPattern } from 'date-fns';
import { diffDays, type LogicalDate } from '@/domain/time';

const utcDate = (date: LogicalDate): Date => new Date(`${date}T00:00:00Z`);

export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/** "Суббота, 7 ноября" — the heading of the Today screen. */
export function formatDayHeader(date: LogicalDate, locale: string): string {
  return capitalize(
    new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(utcDate(date)),
  );
}

/**
 * Short, human label: "сегодня", "завтра", "вчера", otherwise "пт, 13 нояб." (with the year when
 * it differs from `today`'s).
 */
export function relativeDayLabel(date: LogicalDate, today: LogicalDate, locale: string): string {
  const offset = diffDays(today, date);
  if (Math.abs(offset) <= 1) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(offset, 'day');
  }
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(utcDate(date));
}

/** "пн" / "Mon". */
export function formatWeekdayShort(date: LogicalDate, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
    utcDate(date),
  );
}

/** The name of an ISO weekday (Monday = 1), short ("пн") or long ("понедельник"). */
export function weekdayName(isoWeekday: number, locale: string, style: 'short' | 'long'): string {
  // 2 Nov 2026 is a Monday.
  const date = new Date(Date.UTC(2026, 10, 1 + isoWeekday));
  return new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' }).format(date);
}

/** "7 нояб." */
export function formatShortDate(date: LogicalDate, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(utcDate(date));
}

/** "7 ноября 2026 г." — for places with room (activity, tooltips). */
export function formatLongDate(date: LogicalDate, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate(date));
}

/** A logical date written with a `general.date_format` pattern such as `dd.MM.yyyy`. */
export function formatWithPattern(date: LogicalDate, pattern: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  try {
    return formatPattern(new Date(year, month - 1, day), pattern);
  } catch {
    // An invalid user pattern must never break the screen.
    return date;
  }
}

/** `HH:mm` shown in 24 h or 12 h form. */
export function formatClock(time: string, style: '24h' | '12h', locale: string): string {
  if (style === '24h') return time;
  const [h, m] = time.split(':').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

export function formatNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** An instant as a local calendar date, e.g. for "created on …". */
export function formatTimestampDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(iso),
  );
}
