/**
 * Transaction-level operations on recurring series (docs/features/today-and-tasks.md "Recurring
 * tasks"). They take the repositories of an open transaction and never touch the bus, so the task
 * service (completing an `after_completion` instance) and the recurrence service (creating and
 * editing series, the lazy 30-day materialisation) can share them.
 */
import type { TxRepositories } from '@/db/instance';
import type { InsertTask } from '@/db/repositories/tasksRepo';
import {
  nextAfterCompletion,
  parseRecurrence,
  planMaterialization,
  serializeRecurrence,
} from '@/domain/recurrence';
import { orderAfter } from '@/domain/tasks/ordering';
import { isOpen, type Task } from '@/domain/tasks/types';
import { addDays, diffDays, type LogicalDate, type WeekStart } from '@/domain/time';

type SeriesRepos = Pick<TxRepositories, 'tasks'>;

/** The fields an instance copies from its template, placed on `date`. */
export function instanceFields(template: Task, date: LogicalDate): InsertTask {
  // A deadline keeps its distance from the planned day.
  const dueOffset =
    template.dueDate !== null && template.scheduledDate !== null
      ? diffDays(template.scheduledDate, template.dueDate)
      : null;
  return {
    title: template.title,
    description: template.description,
    priority: template.priority,
    difficulty: template.difficulty,
    xpOverride: template.xpOverride,
    estimateMinutes: template.estimateMinutes,
    scheduledDate: date,
    scheduledTime: template.scheduledTime,
    durationMinutes: template.durationMinutes,
    dueDate: dueOffset === null ? null : addDays(date, dueOffset),
    goalId: template.goalId,
    milestoneId: template.milestoneId,
    recurrenceParentId: template.id,
    source: 'recurrence',
    sortOrder: 0,
  };
}

async function insertInstance(
  r: SeriesRepos,
  template: Task,
  date: LogicalDate,
  sortOrder: number,
): Promise<string> {
  const id = await r.tasks.insert({ ...instanceFields(template, date), sortOrder });
  if (template.tags.length > 0) await r.tasks.setTags(id, template.tags);
  return id;
}

/**
 * Creates the instances a `fixed` series is missing up to `today + 30 days` and moves its
 * `generatedThrough` marker. Returns the ids created.
 */
export async function materializeTemplate(
  r: SeriesRepos,
  template: Task,
  today: LogicalDate,
  weekStart: WeekStart,
): Promise<string[]> {
  const rule = parseRecurrence(template.recurrence);
  if (!rule || template.deletedAt !== null || template.scheduledDate === null) return [];
  const plan = planMaterialization({ rule, anchor: template.scheduledDate, today, weekStart });

  const created: string[] = [];
  if (plan.dates.length > 0) {
    const existing = new Set(await r.tasks.instanceDates(template.id));
    let sortOrder = orderAfter(await r.tasks.maxSortOrder());
    for (const date of plan.dates) {
      if (existing.has(date)) continue;
      created.push(await insertInstance(r, template, date, sortOrder));
      sortOrder += 1;
    }
  }
  if (plan.through !== (rule.generatedThrough ?? null)) {
    await r.tasks.update(template.id, {
      recurrence: serializeRecurrence({ ...rule, generatedThrough: plan.through }),
    });
  }
  return created;
}

/** Materialises every live `fixed` series. Returns the number of instances created. */
export async function materializeAll(
  r: SeriesRepos,
  today: LogicalDate,
  weekStart: WeekStart,
): Promise<number> {
  let total = 0;
  for (const template of await r.tasks.listTemplates()) {
    total += (await materializeTemplate(r, template, today, weekStart)).length;
  }
  return total;
}

/**
 * `after_completion`: finishing an instance creates the next one `interval` units later — unless
 * the series has ended (`until`, `count`) or another instance is already open. Returns the new
 * task's id, or `null`.
 */
export async function spawnNextInstance(
  r: SeriesRepos,
  completed: Pick<Task, 'id' | 'recurrenceParentId'>,
  completedDate: LogicalDate,
): Promise<string | null> {
  if (completed.recurrenceParentId === null) return null;
  const template = await r.tasks.get(completed.recurrenceParentId);
  if (template?.deletedAt !== null) return null;
  const rule = parseRecurrence(template.recurrence);
  if (rule?.mode !== 'after_completion') return null;

  const next = nextAfterCompletion(rule, completedDate);
  if (next === null) return null;
  if (rule.count !== undefined && (await r.tasks.countInstances(template.id)) >= rule.count) {
    return null;
  }
  const open = (await r.tasks.listInstances(template.id)).filter(
    (task) => task.id !== completed.id && isOpen(task),
  );
  if (open.length > 0) return null;
  return insertInstance(r, template, next, orderAfter(await r.tasks.maxSortOrder()));
}

/**
 * Takes back what `spawnNextInstance` created when a finished instance is re-opened: the next
 * instance made at or after the completion is removed, provided nobody has touched it yet.
 * Returns the ids removed.
 */
export async function retractNextInstance(
  r: SeriesRepos,
  reopened: Pick<Task, 'id' | 'recurrenceParentId'>,
  completedAt: string,
): Promise<string[]> {
  if (reopened.recurrenceParentId === null) return [];
  const template = await r.tasks.get(reopened.recurrenceParentId);
  if (template?.deletedAt !== null) return [];
  if (parseRecurrence(template.recurrence)?.mode !== 'after_completion') return [];

  const removed: string[] = [];
  for (const task of await r.tasks.listInstances(template.id)) {
    if (task.id === reopened.id || task.status !== 'todo' || task.rolloverCount > 0) continue;
    if (task.createdAt < completedAt) continue;
    await r.tasks.softDelete(task.id);
    removed.push(task.id);
  }
  return removed;
}

/** An instance nobody has worked on: still open, never carried over, not started. */
export function isUntouched(task: Task): boolean {
  return task.status === 'todo' && task.rolloverCount === 0;
}
