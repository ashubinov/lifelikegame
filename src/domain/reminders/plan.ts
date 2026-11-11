/**
 * Reminder planning (docs/features/notifications-tray-hotkeys.md "Notifications"). Pure: given
 * the open tasks, the habits, the settings and "now", list every reminder that should exist in a
 * window around today. The scheduler syncs this list into the `reminders` table by `dedupeKey`, so
 * planning again never duplicates a reminder and a delivered one is never generated again.
 *
 * What a reminder says (and whether it still matters, e.g. the habit was logged meanwhile) is
 * decided when it fires, not here.
 */
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { isScheduledOn } from '../habits/schedule';
import type { HabitSchedule } from '../habits/types';
import { addDays, isoWeekday, logicalDayBounds, type LogicalDate } from '../time';

export const REMINDER_KINDS = [
  'task_time',
  'deadline',
  'habit',
  'morning_plan',
  'evening_review',
  'weekly_review',
  'streak_risk',
  'custom',
] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export type ReminderEntity = 'task' | 'habit' | 'review' | 'custom';

export interface PlannedReminder {
  kind: ReminderKind;
  entityType: ReminderEntity;
  entityId: string | null;
  /** The logical date the reminder is about. */
  date: LogicalDate;
  fireAt: Date;
  /** After this instant the reminder is useless (a held one is dropped instead of delivered). */
  staleAt: Date;
  dedupeKey: string;
  /** A fallback title (the entity's name); the deliverer writes the real text. */
  title: string;
  /** Where a click on the notification leads. */
  route: string;
}

export interface ReminderSettings {
  'notifications.task_reminder': boolean;
  'notifications.task_lead_minutes': number;
  'notifications.deadline_reminder': boolean;
  'notifications.habit_reminder': boolean;
  'notifications.morning_plan': boolean;
  'notifications.morning_time': string;
  'notifications.evening_review': boolean;
  'notifications.weekly_review': boolean;
  'notifications.streak_at_risk': boolean;
  'reviews.daily_time': string;
  'general.day_start_hour': number;
}

export interface PlanTask {
  id: string;
  title: string;
  scheduledDate: LogicalDate | null;
  scheduledTime: string | null;
  dueDate: LogicalDate | null;
}

export interface PlanHabit {
  id: string;
  title: string;
  reminderTime: string | null;
  schedule: HabitSchedule;
  startDate: LogicalDate;
}

export interface PlanInput {
  today: LogicalDate;
  timeZone: string;
  settings: ReminderSettings;
  /** ISO weekday (Monday = 1) of the weekly review. */
  weeklyDay: number;
  tasks: readonly PlanTask[];
  habits: readonly PlanHabit[];
  /** Days planned before today (held reminders of quiet hours) and after it. */
  daysBefore?: number;
  daysAfter?: number;
}

/** Fixed times the spec names. */
export const DEADLINE_TIME = '10:00';
export const STREAK_RISK_TIME = '21:00';
/** A task reminder is still worth showing this long after the task's own start. */
const TASK_STALE_MS = 30 * 60_000;

/**
 * The instant of a wall-clock time on a logical date. A time before the day-start hour belongs
 * to the night after the calendar date (01:30 on the logical 11th is the 12th at 01:30).
 */
export function instantOn(
  date: LogicalDate,
  time: string,
  dayStartHour: number,
  timeZone: string,
): Date {
  const hour = Number(time.slice(0, 2));
  const calendar = hour < dayStartHour ? addDays(date, 1) : date;
  return fromZonedTime(`${calendar}T${time}:00`, timeZone);
}

/** The instant of a wall-clock time on a *calendar* date (deadlines are calendar dates). */
function calendarInstant(date: LogicalDate, time: string, timeZone: string): Date {
  return fromZonedTime(`${date}T${time}:00`, timeZone);
}

export function planReminders(input: PlanInput): PlannedReminder[] {
  const { today, timeZone, settings: s } = input;
  const dayStart = s['general.day_start_hour'];
  const from = addDays(today, -(input.daysBefore ?? 1));
  const to = addDays(today, input.daysAfter ?? 2);
  const dates: LogicalDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const endOf = (date: LogicalDate): Date => logicalDayBounds(date, dayStart, timeZone).end;
  const at = (date: LogicalDate, time: string): Date => instantOn(date, time, dayStart, timeZone);
  const out: PlannedReminder[] = [];

  if (s['notifications.task_reminder']) {
    const lead = s['notifications.task_lead_minutes'] * 60_000;
    for (const task of input.tasks) {
      if (!task.scheduledDate || !task.scheduledTime) continue;
      if (task.scheduledDate < from || task.scheduledDate > to) continue;
      const start = at(task.scheduledDate, task.scheduledTime);
      out.push({
        kind: 'task_time',
        entityType: 'task',
        entityId: task.id,
        date: task.scheduledDate,
        fireAt: new Date(start.getTime() - lead),
        staleAt: new Date(start.getTime() + TASK_STALE_MS),
        dedupeKey: `task_time:${task.id}:${task.scheduledDate}T${task.scheduledTime}:${String(s['notifications.task_lead_minutes'])}`,
        title: task.title,
        route: '/today',
      });
    }
  }

  if (s['notifications.deadline_reminder']) {
    for (const task of input.tasks) {
      if (!task.dueDate) continue;
      const due = task.dueDate;
      // The day before at 10:00, and the due day itself at 10:00.
      const moments: [LogicalDate, 'before' | 'due'][] = [
        [addDays(due, -1), 'before'],
        [due, 'due'],
      ];
      for (const [day, which] of moments) {
        if (day < from || day > to) continue;
        out.push({
          kind: 'deadline',
          entityType: 'task',
          entityId: task.id,
          date: due,
          fireAt: calendarInstant(day, DEADLINE_TIME, timeZone),
          staleAt: endOf(due),
          dedupeKey: `deadline:${task.id}:${due}:${which}`,
          title: task.title,
          route: '/today',
        });
      }
    }
  }

  for (const date of dates) {
    if (s['notifications.habit_reminder']) {
      for (const habit of input.habits) {
        if (!habit.reminderTime || !isScheduledOn(habit, date)) continue;
        out.push({
          kind: 'habit',
          entityType: 'habit',
          entityId: habit.id,
          date,
          fireAt: at(date, habit.reminderTime),
          staleAt: endOf(date),
          dedupeKey: `habit:${habit.id}:${date}`,
          title: habit.title,
          route: '/habits',
        });
      }
    }
    if (s['notifications.morning_plan']) {
      out.push(
        daily(
          'morning_plan',
          date,
          at(date, s['notifications.morning_time']),
          endOf(date),
          '/today',
        ),
      );
    }
    if (s['notifications.evening_review']) {
      out.push(
        daily(
          'evening_review',
          date,
          at(date, s['reviews.daily_time']),
          endOf(date),
          `/journal/review/daily/${date}`,
        ),
      );
    }
    if (s['notifications.weekly_review'] && isoWeekday(date) === input.weeklyDay) {
      // A minute after the evening one, so both are not merged by Windows into one toast.
      const fireAt = new Date(at(date, s['reviews.daily_time']).getTime() + 60_000);
      out.push(daily('weekly_review', date, fireAt, endOf(date), `/journal/review/weekly/${date}`));
    }
    if (s['notifications.streak_at_risk']) {
      out.push(daily('streak_risk', date, at(date, STREAK_RISK_TIME), endOf(date), '/today'));
    }
  }
  return out;
}

function daily(
  kind: ReminderKind,
  date: LogicalDate,
  fireAt: Date,
  staleAt: Date,
  route: string,
): PlannedReminder {
  return {
    kind,
    entityType: kind === 'evening_review' || kind === 'weekly_review' ? 'review' : 'custom',
    entityId: null,
    date,
    fireAt,
    staleAt,
    dedupeKey: `${kind}:${date}`,
    title: '',
    route,
  };
}

// ---- Delivery ----------------------------------------------------------------------------

/** A missed reminder is delivered only when it is at most this late (spec: "< 15 min"). */
export const MISSED_GRACE_MS = 15 * 60_000;

/** Is the wall-clock time of `at` inside `[start, end)`? Handles windows across midnight. */
export function isInQuietHours(at: Date, timeZone: string, start: string, end: string): boolean {
  if (start === end) return false;
  const now = formatInTimeZone(at, timeZone, 'HH:mm');
  return start < end ? now >= start && now < end : now >= start || now < end;
}

export interface DeliveryContext {
  now: Date;
  timeZone: string;
  quiet: { enabled: boolean; start: string; end: string };
  /** Notifications paused from the tray until this instant. */
  pausedUntil: Date | null;
}

export type DeliveryDecision = 'wait' | 'deliver' | 'hold' | 'skip' | 'drop';

/**
 * What to do with a pending reminder now:
 *  - `wait`: not due yet;
 *  - `hold`: due, but quiet hours (or a pause) are on — keep it queued;
 *  - `deliver`: show it;
 *  - `skip`: it was missed by more than 15 minutes (the app was closed) — mark it silently;
 *  - `drop`: it was held through quiet hours and is stale now.
 */
export function decideDelivery(
  reminder: { fireAt: Date; staleAt: Date },
  ctx: DeliveryContext,
): DeliveryDecision {
  const now = ctx.now.getTime();
  const fire = reminder.fireAt.getTime();
  if (fire > now) return 'wait';
  const quietNow =
    ctx.quiet.enabled && isInQuietHours(ctx.now, ctx.timeZone, ctx.quiet.start, ctx.quiet.end);
  const pausedNow = ctx.pausedUntil !== null && ctx.pausedUntil.getTime() > now;
  if (quietNow || pausedNow) return 'hold';
  if (now - fire <= MISSED_GRACE_MS) return 'deliver';
  // Held by quiet hours or a pause: deliver after them while it still matters.
  const firedInQuiet =
    ctx.quiet.enabled &&
    isInQuietHours(reminder.fireAt, ctx.timeZone, ctx.quiet.start, ctx.quiet.end);
  const firedInPause = ctx.pausedUntil !== null && ctx.pausedUntil.getTime() >= fire;
  if (firedInQuiet || firedInPause) {
    return now < reminder.staleAt.getTime() ? 'deliver' : 'drop';
  }
  return 'skip';
}

/** The end of the current quiet-hours window (or the pause), when the held reminders flush. */
export function quietWindowEnd(at: Date, timeZone: string, end: string): Date {
  const today = formatInTimeZone(at, timeZone, 'yyyy-MM-dd');
  const candidate = fromZonedTime(`${today}T${end}:00`, timeZone);
  return candidate.getTime() > at.getTime()
    ? candidate
    : fromZonedTime(`${addDays(today, 1)}T${end}:00`, timeZone);
}
