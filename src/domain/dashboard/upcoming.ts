/**
 * "Ближайшее": deadlines and milestones inside the next N days (the `upcoming` widget).
 */
import type { Goal, Milestone } from '../goals/types';
import type { Task } from '../tasks/types';
import { addDays, type LogicalDate } from '../time';

export type UpcomingKind = 'task' | 'milestone' | 'goal';

export interface UpcomingItem {
  kind: UpcomingKind;
  id: string;
  title: string;
  date: LogicalDate;
  /** The goal a task or milestone belongs to. */
  goalId: string | null;
  goalTitle: string | null;
}

const KIND_ORDER: Record<UpcomingKind, number> = { goal: 0, milestone: 1, task: 2 };

/**
 * Open tasks due, open milestones due and goals reaching their target date in
 * `[today, today + days]`, earliest first (a goal before its milestones before tasks on the same
 * day). Overdue items belong to Today, not here.
 */
export function buildUpcoming(
  input: {
    tasks: readonly Pick<Task, 'id' | 'title' | 'dueDate' | 'goalId' | 'status'>[];
    goals: readonly Pick<Goal, 'id' | 'title' | 'targetDate' | 'status'>[];
    milestones: readonly Pick<Milestone, 'id' | 'title' | 'dueDate' | 'status' | 'goalId'>[];
  },
  today: LogicalDate,
  days: number,
): UpcomingItem[] {
  const last = addDays(today, days);
  const inWindow = (date: LogicalDate | null): date is LogicalDate =>
    date !== null && date >= today && date <= last;
  const openGoals = new Map(
    input.goals
      .filter((goal) => goal.status === 'active' || goal.status === 'paused')
      .map((goal) => [goal.id, goal]),
  );

  const items: UpcomingItem[] = [];
  for (const goal of openGoals.values()) {
    if (inWindow(goal.targetDate)) {
      items.push({
        kind: 'goal',
        id: goal.id,
        title: goal.title,
        date: goal.targetDate,
        goalId: goal.id,
        goalTitle: null,
      });
    }
  }
  for (const milestone of input.milestones) {
    const goal = openGoals.get(milestone.goalId);
    if (!goal || milestone.status !== 'open' || !inWindow(milestone.dueDate)) continue;
    items.push({
      kind: 'milestone',
      id: milestone.id,
      title: milestone.title,
      date: milestone.dueDate,
      goalId: goal.id,
      goalTitle: goal.title,
    });
  }
  for (const task of input.tasks) {
    if (task.status === 'done' || task.status === 'cancelled' || !inWindow(task.dueDate)) continue;
    items.push({
      kind: 'task',
      id: task.id,
      title: task.title,
      date: task.dueDate,
      goalId: task.goalId,
      goalTitle: task.goalId ? (openGoals.get(task.goalId)?.title ?? null) : null,
    });
  }
  return items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.localeCompare(b.title, 'ru'),
  );
}
