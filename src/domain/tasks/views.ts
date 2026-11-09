/**
 * Classifies tasks into the lists the user sees (docs/features/today-and-tasks.md).
 * Pure functions over already-loaded tasks; repositories only fetch the candidate sets.
 */
import { addDays, type LogicalDate } from '../time';
import { isOpen, type Task, type TaskNode } from './types';

const bySortOrder = (a: Task, b: Task): number =>
  a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

/** Open, and planned for a day before `today` (or undated with a deadline already passed). */
export function isOverdue(task: Task, today: LogicalDate): boolean {
  if (!isOpen(task)) return false;
  if (task.scheduledDate !== null) return task.scheduledDate < today;
  return task.dueDate !== null && task.dueDate < today;
}

/** The deadline passed while the task is still open (drives the red due chip). */
export function isDuePassed(task: Task, today: LogicalDate): boolean {
  return isOpen(task) && task.dueDate !== null && task.dueDate < today;
}

/** Inbox = open top-level tasks with neither a date nor a goal. */
export function isInbox(task: Task): boolean {
  return (
    isOpen(task) &&
    task.parentTaskId === null &&
    task.scheduledDate === null &&
    task.goalId === null &&
    task.recurrence === null
  );
}

export interface TodayView {
  overdue: TaskNode[];
  today: TaskNode[];
  doneToday: TaskNode[];
  /** Tasks finished today. */
  done: number;
  /** Finished today + still to do today (overdue is shown separately and not counted). */
  planned: number;
  /** Sum of `estimate_minutes` over today's plan (open and finished). */
  plannedMinutes: number;
}

/**
 * Splits the data behind the Today screen.
 * @param open every open top-level task (any date)
 * @param doneToday top-level tasks completed on `today`
 */
export function buildTodayView(
  open: readonly TaskNode[],
  doneToday: readonly TaskNode[],
  today: LogicalDate,
): TodayView {
  const overdue = open
    .filter((task) => isOverdue(task, today))
    .sort(
      (a, b) =>
        (a.scheduledDate ?? a.dueDate ?? '').localeCompare(b.scheduledDate ?? b.dueDate ?? '') ||
        bySortOrder(a, b),
    );
  const planned = open.filter((task) => task.scheduledDate === today).sort(bySortOrder);
  const done = [...doneToday].sort((a, b) =>
    (b.completedAt ?? '').localeCompare(a.completedAt ?? ''),
  );
  const minutes = [...planned, ...done].reduce((sum, task) => sum + (task.estimateMinutes ?? 0), 0);
  return {
    overdue,
    today: planned,
    doneToday: done,
    done: done.length,
    planned: planned.length + done.length,
    plannedMinutes: minutes,
  };
}

export interface DayGroup {
  date: LogicalDate;
  tasks: TaskNode[];
}

/**
 * The next `days` days after today, grouped by day. Days without tasks are left out. With
 * `includeToday` the groups start on today itself (the calendar's agenda).
 */
export function groupUpcoming(
  open: readonly TaskNode[],
  today: LogicalDate,
  days = 14,
  includeToday = false,
): DayGroup[] {
  const last = addDays(today, days);
  const groups = new Map<LogicalDate, TaskNode[]>();
  for (const task of open) {
    const date = task.scheduledDate;
    if (date === null || date > last || (includeToday ? date < today : date <= today)) continue;
    const list = groups.get(date) ?? [];
    list.push(task);
    groups.set(date, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, tasks]) => ({
      date,
      // Time-blocked tasks first (by time), then manual order.
      tasks: tasks.sort((a, b) => {
        const timeA = a.scheduledTime ?? '99:99';
        const timeB = b.scheduledTime ?? '99:99';
        return timeA.localeCompare(timeB) || bySortOrder(a, b);
      }),
    }));
}

/** Open tasks with no date and no goal, newest first. */
export function buildInbox(open: readonly TaskNode[]): TaskNode[] {
  return open.filter(isInbox).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The calendar's "Unscheduled" list: open top-level tasks without a date (inbox and goal tasks),
 * oldest first so the longest-waiting ones are at the top.
 */
export function buildUnscheduled(open: readonly TaskNode[]): TaskNode[] {
  return open
    .filter(
      (task) =>
        task.scheduledDate === null && task.parentTaskId === null && task.recurrence === null,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Open tasks planned for one day that have no time yet (the day view's time-blocking backlog). */
export function untimedOn(open: readonly TaskNode[], date: LogicalDate): TaskNode[] {
  return open
    .filter((task) => task.scheduledDate === date && task.scheduledTime === null)
    .sort(bySortOrder);
}

/** Counts the sidebar badge shows: what is still to do today (overdue included). */
export function remainingToday(view: Pick<TodayView, 'overdue' | 'today'>): number {
  return view.overdue.length + view.today.length;
}

/** Planned minutes over capacity? Returns the overshoot in minutes (0 when within). */
export function capacityOverflow(plannedMinutes: number, capacityMinutes: number): number {
  return Math.max(0, plannedMinutes - capacityMinutes);
}
