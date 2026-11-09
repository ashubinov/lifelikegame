/**
 * Calendar mapping (docs/features/calendar.md).
 *
 * The app stores *logical* dates: a task at 01:00 on logical day D really happens at 01:00 on
 * D + 1 when the day starts at 04:00. The calendar shows real clock time, so every move between
 * the two worlds goes through `toRealDateTime` / `fromRealDateTime`. All values are plain strings
 * (`YYYY-MM-DD`, `HH:mm`) so nothing depends on the machine's time zone.
 */
import { addDays, diffDays, type LogicalDate } from '../time';
import type { Task } from '../tasks/types';

export const CALENDAR_VIEWS = ['week', 'month', 'day', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export const SLOT_MINUTES = [15, 30, 60] as const;
export type SlotMinutes = (typeof SLOT_MINUTES)[number];

export const MIN_BLOCK_MINUTES = 5;
export const MAX_BLOCK_MINUTES = 1440;

export interface DateTimeParts {
  /** `YYYY-MM-DD` (real calendar day). */
  date: string;
  /** `HH:mm`. */
  time: string;
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** `date time + minutes`, rolling over midnight in either direction. */
export function addMinutes(parts: DateTimeParts, minutes: number): DateTimeParts {
  const total = timeToMinutes(parts.time) + minutes;
  const dayShift = Math.floor(total / 1440);
  return { date: addDays(parts.date, dayShift), time: minutesToTime(total - dayShift * 1440) };
}

/** Minutes from `a` to `b` (negative when `b` is earlier). */
export function minutesBetween(a: DateTimeParts, b: DateTimeParts): number {
  return diffDays(a.date, b.date) * 1440 + timeToMinutes(b.time) - timeToMinutes(a.time);
}

/** Logical date + time of a task → the real clock moment it happens at. */
export function toRealDateTime(
  date: LogicalDate,
  time: string,
  dayStartHour: number,
): DateTimeParts {
  const beforeDayStart = timeToMinutes(time) < dayStartHour * 60;
  return { date: beforeDayStart ? addDays(date, 1) : date, time };
}

/** Real clock moment (a drop target) → the logical date + time to store. */
export function fromRealDateTime(
  date: string,
  time: string,
  dayStartHour: number,
): { scheduledDate: LogicalDate; scheduledTime: string } {
  const beforeDayStart = timeToMinutes(time) < dayStartHour * 60;
  return { scheduledDate: beforeDayStart ? addDays(date, -1) : date, scheduledTime: time };
}

// ---- Events ---------------------------------------------------------------------------------

export type CalendarEventKind = 'task' | 'milestone' | 'goal' | 'deadline' | 'habit';

/** One thing drawn on the calendar. Dates are local and offset-free, as FullCalendar expects. */
export interface CalendarEvent {
  /** Unique across kinds: `task:<id>`, `milestone:<id>`, `goal:<id>`, `deadline:<id>`, `habit:<id>:<date>`. */
  id: string;
  kind: CalendarEventKind;
  title: string;
  /** `YYYY-MM-DD` for all-day events, `YYYY-MM-DDTHH:mm:00` otherwise. */
  start: string;
  end: string | null;
  allDay: boolean;
  done: boolean;
  /** Accent colour (a goal's colour), or `null` for the theme accent. */
  color: string | null;
  /** Can be dragged and resized. */
  editable: boolean;
  taskId: string | null;
  goalId: string | null;
  habitId: string | null;
}

const iso = (parts: DateTimeParts): string => `${parts.date}T${parts.time}:00`;

export interface TaskEventOptions {
  dayStartHour: number;
  /** Block length when a task has a time but no `duration_minutes`. */
  defaultDurationMinutes: number;
  color: string | null;
}

/** A scheduled task as an event; `null` when it has no date. */
export function taskToEvent(
  task: Pick<
    Task,
    'id' | 'title' | 'status' | 'scheduledDate' | 'scheduledTime' | 'durationMinutes' | 'goalId'
  >,
  options: TaskEventOptions,
): CalendarEvent | null {
  if (task.scheduledDate === null) return null;
  const base = {
    id: `task:${task.id}`,
    kind: 'task' as const,
    title: task.title,
    done: task.status === 'done',
    color: options.color,
    editable: true,
    taskId: task.id,
    goalId: task.goalId,
    habitId: null,
  };
  if (task.scheduledTime === null) {
    return { ...base, start: task.scheduledDate, end: null, allDay: true };
  }
  const start = toRealDateTime(task.scheduledDate, task.scheduledTime, options.dayStartHour);
  const end = addMinutes(start, task.durationMinutes ?? options.defaultDurationMinutes);
  return { ...base, start: iso(start), end: iso(end), allDay: false };
}

/** A deadline flag on the day a task is due (thin red marker, separate from scheduling). */
export function deadlineToEvent(
  task: Pick<Task, 'id' | 'title' | 'dueDate' | 'goalId'>,
): CalendarEvent | null {
  if (task.dueDate === null) return null;
  return {
    id: `deadline:${task.id}`,
    kind: 'deadline',
    title: task.title,
    start: task.dueDate,
    end: null,
    allDay: true,
    done: false,
    color: null,
    editable: false,
    taskId: task.id,
    goalId: task.goalId,
    habitId: null,
  };
}

export function milestoneToEvent(
  milestone: {
    id: string;
    title: string;
    dueDate: LogicalDate | null;
    status: string;
    goalId: string;
  },
  color: string | null,
): CalendarEvent | null {
  if (milestone.dueDate === null) return null;
  return {
    id: `milestone:${milestone.id}`,
    kind: 'milestone',
    title: milestone.title,
    start: milestone.dueDate,
    end: null,
    allDay: true,
    done: milestone.status === 'done',
    color,
    editable: false,
    taskId: null,
    goalId: milestone.goalId,
    habitId: null,
  };
}

export function goalDeadlineToEvent(
  goal: { id: string; title: string; targetDate: LogicalDate | null; status: string },
  color: string | null,
): CalendarEvent | null {
  if (goal.targetDate === null) return null;
  return {
    id: `goal:${goal.id}`,
    kind: 'goal',
    title: goal.title,
    start: goal.targetDate,
    end: null,
    allDay: true,
    done: goal.status === 'completed',
    color,
    editable: false,
    taskId: null,
    goalId: goal.id,
    habitId: null,
  };
}

export function habitToEvent(
  habit: { id: string; title: string; color: string | null },
  date: LogicalDate,
  done: boolean,
): CalendarEvent {
  return {
    id: `habit:${habit.id}:${date}`,
    kind: 'habit',
    title: habit.title,
    start: date,
    end: null,
    allDay: true,
    done,
    color: habit.color,
    editable: false,
    taskId: null,
    goalId: null,
    habitId: habit.id,
  };
}

// ---- Interactions ------------------------------------------------------------------------------

export interface Schedule {
  scheduledDate: LogicalDate;
  scheduledTime: string | null;
}

/**
 * Where a task lands when it is dropped on the calendar. A drop on the all-day row clears the
 * time; a drop on the time grid stores the logical date that owns that clock time.
 */
export function dropToSchedule(
  target: { allDay: boolean; date: string; time: string | null },
  dayStartHour: number,
): Schedule {
  if (target.allDay || target.time === null) {
    return { scheduledDate: target.date, scheduledTime: null };
  }
  return fromRealDateTime(target.date, target.time, dayStartHour);
}

/** The block length after a resize, snapped to 5 minutes and kept within a sensible range. */
export function resizedDuration(start: DateTimeParts, end: DateTimeParts): number {
  const raw = minutesBetween(start, end);
  const snapped = Math.round(raw / 5) * 5;
  return Math.min(MAX_BLOCK_MINUTES, Math.max(MIN_BLOCK_MINUTES, snapped));
}

/** The first and last real day a visible logical range needs data for (one day of slack). */
export function dataRange(
  visibleStart: string,
  visibleEnd: string,
): { from: LogicalDate; to: LogicalDate } {
  return { from: addDays(visibleStart, -1), to: addDays(visibleEnd, 1) };
}

/** Visible hour range → FullCalendar's `slotMinTime` / `slotMaxTime` (`24:00:00` is allowed). */
export function slotBounds(startHour: number, endHour: number): { min: string; max: string } {
  const start = Math.min(Math.max(0, Math.floor(startHour)), 23);
  const end = Math.min(Math.max(start + 1, Math.floor(endHour)), 24);
  const pad = (n: number): string => `${String(n).padStart(2, '0')}:00:00`;
  return { min: pad(start), max: pad(end) };
}
