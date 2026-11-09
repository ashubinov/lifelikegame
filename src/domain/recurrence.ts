/**
 * Recurring tasks (docs/features/today-and-tasks.md "Recurring tasks").
 *
 * A *template* is a task row whose `recurrence` column holds a rule; its *instances* are ordinary
 * tasks that point back at it through `recurrence_parent_id`.
 *
 *  - `fixed`: instances sit on the rule's calendar. The next `MATERIALIZE_HORIZON_DAYS` days are
 *    created lazily; `generatedThrough` remembers how far that has gone, so a deleted or moved
 *    instance is never created a second time.
 *  - `after_completion`: exactly one instance is open at a time; finishing it creates the next one
 *    `interval` units later (`nextAfterCompletion`).
 *
 * Everything here is pure calendar arithmetic on `YYYY-MM-DD` strings.
 */
import { z } from 'zod';
import {
  addDays,
  addMonths,
  diffDays,
  isLogicalDate,
  isoWeekday,
  makeLogicalDate,
  startOfWeek,
  type LogicalDate,
  type WeekStart,
} from './time';

export const RECURRENCE_FREQS = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type RecurrenceFreq = (typeof RECURRENCE_FREQS)[number];

export const RECURRENCE_MODES = ['fixed', 'after_completion'] as const;
export type RecurrenceMode = (typeof RECURRENCE_MODES)[number];

/** How far ahead `fixed` series are materialised. */
export const MATERIALIZE_HORIZON_DAYS = 30;

const MAX_PERIODS = 60_000;

const logicalDate = z.string().refine(isLogicalDate, 'Expected a real date as YYYY-MM-DD');

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

export const recurrenceSchema = z.object({
  freq: z.enum(RECURRENCE_FREQS),
  interval: z.number().int().min(1).max(999).default(1),
  /** ISO weekdays, Monday = 1 … Sunday = 7 (weekly rules). Default: the anchor's weekday. */
  byWeekday: z
    .array(z.number().int().min(1).max(7))
    .min(1)
    .max(7)
    .transform(uniqueSorted)
    .optional(),
  /** Days of the month (monthly rules). Default: the anchor's day. 31 means "the last day" in short months. */
  byMonthDay: z
    .array(z.number().int().min(1).max(31))
    .min(1)
    .max(31)
    .transform(uniqueSorted)
    .optional(),
  until: logicalDate.optional(),
  /** Total number of occurrences, the first one included. */
  count: z.number().int().min(1).max(10_000).optional(),
  mode: z.enum(RECURRENCE_MODES).default('fixed'),
  /** Bookkeeping of `fixed` series: the last day up to which instances were created. */
  generatedThrough: logicalDate.nullable().optional(),
});

export type Recurrence = z.output<typeof recurrenceSchema>;
export type RecurrenceInput = z.input<typeof recurrenceSchema>;

/** Parses the JSON stored in `tasks.recurrence`; `null` for empty or invalid content. */
export function parseRecurrence(text: string | null | undefined): Recurrence | null {
  if (!text) return null;
  try {
    const result = recurrenceSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function serializeRecurrence(rule: RecurrenceInput | Recurrence): string {
  return JSON.stringify(recurrenceSchema.parse(rule));
}

/** A sensible rule for a freshly picked frequency, anchored on a date. */
export function defaultRule(freq: RecurrenceFreq, anchor: LogicalDate): Recurrence {
  return recurrenceSchema.parse({
    freq,
    interval: 1,
    mode: 'fixed',
    byWeekday: freq === 'weekly' ? [isoWeekday(anchor)] : undefined,
    byMonthDay: freq === 'monthly' ? [Number(anchor.slice(8, 10))] : undefined,
    generatedThrough: anchor,
  });
}

// ---- Calendar helpers ----------------------------------------------------------------------

const WEEK_START_ISO: Record<WeekStart, number> = { monday: 1, sunday: 7, saturday: 6 };

function daysInMonthOf(firstOfMonth: LogicalDate): number {
  return Number(addDays(addMonths(firstOfMonth, 1), -1).slice(8, 10));
}

function firstOfMonth(date: LogicalDate): LogicalDate {
  return `${date.slice(0, 7)}-01`;
}

function monthIndex(date: LogicalDate): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/**
 * Every occurrence date of the rule in order, starting at `anchor`. Infinite unless the rule has
 * `until` / `count`; callers stop reading. With `from` (and no `count`) the generator jumps close
 * to that date instead of walking from the anchor.
 */
export function* iterateOccurrences(
  rule: Recurrence,
  anchor: LogicalDate,
  options: { weekStart?: WeekStart; from?: LogicalDate } = {},
): Generator<LogicalDate> {
  const weekStart = options.weekStart ?? 'monday';
  const { interval } = rule;
  const jump = options.from !== undefined && options.from > anchor ? options.from : undefined;

  if (rule.freq === 'daily') {
    let k = jump ? Math.max(0, Math.floor(diffDays(anchor, jump) / interval) - 1) : 0;
    for (let guard = 0; guard < MAX_PERIODS; guard += 1, k += 1) {
      yield addDays(anchor, k * interval);
    }
    return;
  }

  if (rule.freq === 'weekly') {
    const base = startOfWeek(anchor, weekStart);
    const weekdays = rule.byWeekday ?? [isoWeekday(anchor)];
    const offsets = weekdays
      .map((day) => (day - WEEK_START_ISO[weekStart] + 7) % 7)
      .sort((a, b) => a - b);
    let k = jump ? Math.max(0, Math.floor(diffDays(base, jump) / (7 * interval)) - 1) : 0;
    for (let guard = 0; guard < MAX_PERIODS; guard += 1, k += 1) {
      const weekDate = addDays(base, 7 * interval * k);
      for (const offset of offsets) {
        const date = addDays(weekDate, offset);
        if (date >= anchor) yield date;
      }
    }
    return;
  }

  if (rule.freq === 'monthly') {
    const base = firstOfMonth(anchor);
    const days = rule.byMonthDay ?? [Number(anchor.slice(8, 10))];
    let k = jump
      ? Math.max(0, Math.floor((monthIndex(jump) - monthIndex(anchor)) / interval) - 1)
      : 0;
    for (let guard = 0; guard < MAX_PERIODS; guard += 1, k += 1) {
      const first = addMonths(base, interval * k);
      const last = daysInMonthOf(first);
      const seen = new Set<number>();
      for (const day of days) {
        const clamped = Math.min(day, last);
        if (seen.has(clamped)) continue;
        seen.add(clamped);
      }
      for (const day of [...seen].sort((a, b) => a - b)) {
        const date = makeLogicalDate(Number(first.slice(0, 4)), Number(first.slice(5, 7)), day);
        if (date !== undefined && date >= anchor) yield date;
      }
    }
    return;
  }

  // yearly: the anchor's month and day, clamped (Feb 29 → Feb 28 in common years).
  let k = jump
    ? Math.max(
        0,
        Math.floor((Number(jump.slice(0, 4)) - Number(anchor.slice(0, 4))) / interval) - 1,
      )
    : 0;
  for (let guard = 0; guard < MAX_PERIODS; guard += 1, k += 1) {
    yield addMonths(anchor, 12 * interval * k);
  }
}

export interface OccurrenceOptions {
  weekStart?: WeekStart;
}

/** Occurrence dates in `[from, to]`, honouring `until` and `count`. */
export function occurrencesBetween(
  rule: Recurrence,
  anchor: LogicalDate,
  from: LogicalDate,
  to: LogicalDate,
  options: OccurrenceOptions = {},
): LogicalDate[] {
  if (to < from) return [];
  const result: LogicalDate[] = [];
  const counted = rule.count !== undefined;
  let seen = 0;
  for (const date of iterateOccurrences(rule, anchor, {
    weekStart: options.weekStart,
    from: counted ? undefined : from,
  })) {
    if (rule.until !== undefined && date > rule.until) break;
    if (date > to) break;
    seen += 1;
    if (rule.count !== undefined && seen > rule.count) break;
    if (date >= from) result.push(date);
  }
  return result;
}

export function isOccurrence(
  rule: Recurrence,
  anchor: LogicalDate,
  date: LogicalDate,
  options: OccurrenceOptions = {},
): boolean {
  return occurrencesBetween(rule, anchor, date, date, options).length > 0;
}

/**
 * `after_completion`: the date of the next instance, `interval` units after the day the previous
 * one was finished. `null` when the series has ended (`until`). Day-of-week and month-day lists
 * are ignored in this mode: the spacing is all that matters.
 */
export function nextAfterCompletion(
  rule: Recurrence,
  completedDate: LogicalDate,
): LogicalDate | null {
  let next: LogicalDate;
  switch (rule.freq) {
    case 'daily':
      next = addDays(completedDate, rule.interval);
      break;
    case 'weekly':
      next = addDays(completedDate, 7 * rule.interval);
      break;
    case 'monthly':
      next = addMonths(completedDate, rule.interval);
      break;
    case 'yearly':
      next = addMonths(completedDate, 12 * rule.interval);
      break;
  }
  return rule.until !== undefined && next > rule.until ? null : next;
}

export interface MaterializationPlan {
  /** Dates that still need an instance (oldest first). */
  dates: LogicalDate[];
  /** The new value of `generatedThrough`. */
  through: LogicalDate | null;
}

/**
 * Which instances of a `fixed` series have to be created now. Occurrences before `today` are never
 * created retroactively (a template that sat unused for a month does not flood the list with
 * overdue copies); everything up to `today + horizonDays` is.
 */
export function planMaterialization(args: {
  rule: Recurrence;
  anchor: LogicalDate;
  today: LogicalDate;
  horizonDays?: number;
  weekStart?: WeekStart;
}): MaterializationPlan {
  const { rule, anchor, today } = args;
  const through = rule.generatedThrough ?? null;
  if (rule.mode !== 'fixed') return { dates: [], through };

  const horizon = addDays(today, args.horizonDays ?? MATERIALIZE_HORIZON_DAYS);
  const resumeAt = through === null ? anchor : addDays(through, 1);
  const from = resumeAt > today ? resumeAt : today;
  const newThrough = through !== null && through > horizon ? through : horizon;
  if (from > horizon) return { dates: [], through: newThrough };
  return {
    dates: occurrencesBetween(rule, anchor, from, horizon, { weekStart: args.weekStart }),
    through: newThrough,
  };
}

/** `true` once a series can produce nothing more (past `until`, or `count` used up). */
export function hasEnded(
  rule: Recurrence,
  anchor: LogicalDate,
  today: LogicalDate,
  options: OccurrenceOptions = {},
): boolean {
  if (rule.until !== undefined && rule.until < today) {
    return occurrencesBetween(rule, anchor, today, rule.until, options).length === 0;
  }
  if (rule.count === undefined) return false;
  const horizon = addDays(today, 3650);
  return occurrencesBetween(rule, anchor, today, horizon, options).length === 0;
}
