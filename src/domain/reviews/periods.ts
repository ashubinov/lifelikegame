/**
 * Review periods (docs/features/reviews-journal-focus.md): a daily review covers one logical
 * day, a weekly one the week that contains the date (by `general.week_start`), a monthly one the
 * calendar month. `period_start` is the key: one review of each type per period.
 */
import {
  addDays,
  addMonths,
  endOfWeek,
  isoWeekday,
  startOfWeek,
  type LogicalDate,
  type WeekStart,
} from '../time';

export const REVIEW_TYPES = ['daily', 'weekly', 'monthly'] as const;
export type ReviewType = (typeof REVIEW_TYPES)[number];

export interface ReviewPeriod {
  type: ReviewType;
  start: LogicalDate;
  end: LogicalDate;
}

export function reviewPeriod(
  type: ReviewType,
  date: LogicalDate,
  weekStart: WeekStart = 'monday',
): ReviewPeriod {
  switch (type) {
    case 'daily':
      return { type, start: date, end: date };
    case 'weekly':
      return { type, start: startOfWeek(date, weekStart), end: endOfWeek(date, weekStart) };
    case 'monthly': {
      const start = `${date.slice(0, 7)}-01`;
      return { type, start, end: addDays(addMonths(start, 1), -1) };
    }
  }
}

/** Every logical date of a period, oldest first. */
export function periodDates(period: Pick<ReviewPeriod, 'start' | 'end'>): LogicalDate[] {
  const dates: LogicalDate[] = [];
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** The period just before this one (the same type). */
export function previousPeriod(
  period: ReviewPeriod,
  weekStart: WeekStart = 'monday',
): ReviewPeriod {
  return reviewPeriod(period.type, addDays(period.start, -1), weekStart);
}

/** ISO 8601 week label of a date, e.g. `2026-W46` (Monday-based, the Thursday decides the year). */
export function isoWeekLabel(date: LogicalDate): string {
  const thursday = addDays(date, 4 - isoWeekday(date));
  const year = Number(thursday.slice(0, 4));
  const jan1 = `${String(year)}-01-01`;
  const firstThursday = addDays(jan1, (4 - isoWeekday(jan1) + 7) % 7);
  const week =
    Math.round(
      (Date.parse(`${thursday}T00:00:00Z`) - Date.parse(`${firstThursday}T00:00:00Z`)) /
        (7 * 86_400_000),
    ) + 1;
  return `${String(year)}-W${String(week).padStart(2, '0')}`;
}

/**
 * The label of a weekly period: the ISO week of its Thursday-ish middle, so a week that starts on
 * Sunday or Saturday still gets the ISO week most of its days belong to.
 */
export function weekLabel(period: Pick<ReviewPeriod, 'start'>): string {
  return isoWeekLabel(addDays(period.start, 3));
}

/** `2026-11` for a monthly period. */
export function monthLabel(period: Pick<ReviewPeriod, 'start'>): string {
  return period.start.slice(0, 7);
}

/** Is the period over (or ending today) so that its review makes sense to write now? */
export function isReviewable(period: ReviewPeriod, today: LogicalDate): boolean {
  return period.start <= today;
}

/**
 * Should the app suggest this review today? Daily: every day; weekly: on `weeklyDay`; monthly:
 * on the last day of the month. (Writing one later is always allowed.)
 */
export function isSuggestedDay(type: ReviewType, today: LogicalDate, weeklyDay: number): boolean {
  if (type === 'daily') return true;
  if (type === 'weekly') return isoWeekday(today) === weeklyDay;
  return reviewPeriod('monthly', today).end === today;
}

export const WEEKDAY_NAMES = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type WeekdayName = (typeof WEEKDAY_NAMES)[number];

/** ISO weekday number (Monday = 1) of a weekday name. */
export function weekdayNumber(name: WeekdayName): number {
  return WEEKDAY_NAMES.indexOf(name) + 1;
}
