/**
 * Time model of the app (docs/01-architecture.md §6).
 *
 * - Domain code never reads the system clock; callers pass a `Clock` or a `now: Date`.
 * - A *logical date* (`YYYY-MM-DD`) is the user's "day". It rolls over at `dayStartHour`
 *   in the user's time zone (default 04:00), so a task completed at 01:30 belongs to
 *   the previous day.
 * - Day-level arithmetic is done on calendar strings (naive UTC maths), so it can never
 *   be skewed by DST or the machine's time zone.
 */
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export interface Clock {
  now(): Date;
}

/** A calendar day as `YYYY-MM-DD` (already adjusted for the day-start hour). */
export type LogicalDate = string;

export type WeekStart = 'monday' | 'sunday' | 'saturday';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** `true` for a real calendar date written as `YYYY-MM-DD` (rejects `2026-02-30`). */
export function isLogicalDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [, y, mo, d] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  return toDateString(ms) === value;
}

function assertLogicalDate(value: string): void {
  if (!isLogicalDate(value)) throw new RangeError(`Invalid logical date: "${value}"`);
}

function assertDayStartHour(hour: number): void {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError(`dayStartHour must be an integer 0..23, got ${hour}`);
  }
}

function toUtcMs(date: LogicalDate): number {
  assertLogicalDate(date);
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function toDateString(utcMs: number): LogicalDate {
  return new Date(utcMs).toISOString().slice(0, 10);
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Adds (or subtracts) whole calendar days. */
export function addDays(date: LogicalDate, days: number): LogicalDate {
  return toDateString(toUtcMs(date) + days * MS_PER_DAY);
}

/**
 * Adds (or subtracts) calendar months. The day of the month is clamped to the length of the
 * target month, so Jan 31 + 1 month = Feb 28/29 (never "Mar 3").
 */
export function addMonths(date: LogicalDate, months: number): LogicalDate {
  const ms = toUtcMs(date);
  const d = new Date(ms);
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toDateString(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay)));
}

/** Builds a validated logical date from its parts, or `undefined` for a non-existent day. */
export function makeLogicalDate(year: number, month: number, day: number): LogicalDate | undefined {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return undefined;
  const text = `${String(year)}-${pad2(month)}-${pad2(day)}`;
  return isLogicalDate(text) ? text : undefined;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from: LogicalDate, to: LogicalDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

/** ISO weekday: Monday = 1 … Sunday = 7. */
export function isoWeekday(date: LogicalDate): number {
  const day = new Date(toUtcMs(date)).getUTCDay();
  return day === 0 ? 7 : day;
}

const WEEK_START_ISO: Record<WeekStart, number> = { monday: 1, sunday: 7, saturday: 6 };

export function startOfWeek(date: LogicalDate, weekStart: WeekStart = 'monday'): LogicalDate {
  const delta = (isoWeekday(date) - WEEK_START_ISO[weekStart] + 7) % 7;
  return addDays(date, -delta);
}

export function endOfWeek(date: LogicalDate, weekStart: WeekStart = 'monday'): LogicalDate {
  return addDays(startOfWeek(date, weekStart), 6);
}

/**
 * The logical date for an instant: the wall-clock date in `timeZone`, moved back one
 * day while the wall-clock hour is before `dayStartHour`.
 */
export function getLogicalDate(now: Date, dayStartHour: number, timeZone: string): LogicalDate {
  assertDayStartHour(dayStartHour);
  const wall = formatInTimeZone(now, timeZone, "yyyy-MM-dd'T'HH");
  const date = wall.slice(0, 10);
  const hour = Number(wall.slice(11, 13));
  return hour < dayStartHour ? addDays(date, -1) : date;
}

/**
 * The half-open instant range `[start, end)` covered by a logical day.
 * Useful for queries over timestamps ("everything done on this logical day").
 * The range is 23h or 25h long on days with a DST change that falls inside it.
 */
export function logicalDayBounds(
  date: LogicalDate,
  dayStartHour: number,
  timeZone: string,
): { start: Date; end: Date } {
  assertLogicalDate(date);
  assertDayStartHour(dayStartHour);
  const at = (d: LogicalDate): Date => fromZonedTime(`${d}T${pad2(dayStartHour)}:00:00`, timeZone);
  return { start: at(date), end: at(addDays(date, 1)) };
}
