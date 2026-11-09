/**
 * Recurring-series actions: turn a task into a series, change the whole series ("all future
 * instances"), stop it, and keep `fixed` series materialised 30 days ahead.
 *
 * The task the user turns into a series stays exactly where it is — it becomes the first instance;
 * a hidden *template* row (the one carrying the rule) is created next to it. Editing an instance
 * normally changes just that instance ("only this one"); `updateSeries` is the "all future
 * instances" half.
 *
 * Built from injected dependencies like the other services; `actions.ts` binds the real ones.
 */
import type { Repositories, TxRepositories } from '@/db/instance';
import {
  parseRecurrence,
  recurrenceSchema,
  serializeRecurrence,
  type Recurrence,
  type RecurrenceInput,
} from '@/domain/recurrence';
import type { Settings } from '@/domain/settings/schema';
import { orderAfter } from '@/domain/tasks/ordering';
import { isOpen, type Task, type TaskPatch } from '@/domain/tasks/types';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import { isUntouched, materializeAll, materializeTemplate } from './recurrenceOps';

export type RecurrenceErrorCode =
  'not_found' | 'not_series' | 'already_series' | 'subtask' | 'invalid_rule';

export class RecurrenceError extends Error {
  constructor(
    readonly code: RecurrenceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'RecurrenceError';
  }
}

export interface RecurrenceServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
}

export interface ActionOptions {
  record?: boolean;
}

/** Fields "all future instances" may change. Dates stay out: the rule decides them. */
export type SeriesFields = Pick<
  TaskPatch,
  | 'title'
  | 'description'
  | 'priority'
  | 'difficulty'
  | 'xpOverride'
  | 'estimateMinutes'
  | 'scheduledTime'
  | 'durationMinutes'
  | 'goalId'
  | 'milestoneId'
  | 'tags'
>;

export interface SeriesInfo {
  template: Task;
  rule: Recurrence;
}

/** A row captured so a series edit can be undone and redone exactly. */
interface Snapshot {
  task: Task;
}

type Columns = Parameters<TxRepositories['tasks']['update']>[1];

function columnsOf(task: Task): Columns {
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    difficulty: task.difficulty,
    xpOverride: task.xpOverride,
    estimateMinutes: task.estimateMinutes,
    scheduledDate: task.scheduledDate,
    scheduledTime: task.scheduledTime,
    durationMinutes: task.durationMinutes,
    dueDate: task.dueDate,
    goalId: task.goalId,
    milestoneId: task.milestoneId,
    status: task.status,
    rolloverCount: task.rolloverCount,
    recurrence: task.recurrence,
    recurrenceParentId: task.recurrenceParentId,
  };
}

export function createRecurrenceService(deps: RecurrenceServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus, undo } = deps;

  const todayOf = (): LogicalDate =>
    getLogicalDate(clock.now(), getSettings()['general.day_start_hour'], timeZone);
  const weekStart = () => getSettings()['general.week_start'];

  async function requireTask(r: Pick<TxRepositories, 'tasks'>, id: string): Promise<Task> {
    const task = await r.tasks.get(id);
    if (task?.deletedAt === null) return task;
    throw new RecurrenceError('not_found', `Task ${id} not found`);
  }

  /** The template of a series, given an instance (or the template itself). */
  async function seriesOf(r: Pick<TxRepositories, 'tasks'>, task: Task): Promise<SeriesInfo> {
    const templateId = task.recurrence !== null ? task.id : task.recurrenceParentId;
    const template = templateId ? await r.tasks.get(templateId) : undefined;
    const rule = template?.deletedAt === null ? parseRecurrence(template.recurrence) : null;
    if (!template || !rule)
      throw new RecurrenceError('not_series', 'The task is not part of a series');
    return { template, rule };
  }

  /** Writes a set of rows back to the state captured in `rows`, restoring deleted ones. */
  async function restoreRows(rows: readonly Snapshot[]): Promise<void> {
    await repos.inTx(async (r) => {
      for (const { task } of rows) {
        await r.tasks.update(task.id, columnsOf(task));
        await r.tasks.setTags(task.id, task.tags);
        if (task.deletedAt === null) await r.tasks.restore(task.id);
        else await r.tasks.softDelete(task.id);
      }
    });
    bus.emit({ type: 'recurrence.materialized', created: 0 });
  }

  async function snapshotOf(
    r: Pick<TxRepositories, 'tasks'>,
    ids: readonly string[],
  ): Promise<Snapshot[]> {
    return (await r.tasks.getMany(ids)).map((task) => ({ task }));
  }

  // ---- Turn a task into a series --------------------------------------------------------------

  async function makeRecurring(
    taskId: string,
    input: RecurrenceInput,
    options: ActionOptions = {},
  ): Promise<SeriesInfo> {
    const parsed = recurrenceSchema.safeParse(input);
    if (!parsed.success) throw new RecurrenceError('invalid_rule', 'Invalid recurrence rule');
    const today = todayOf();

    const outcome = await repos.inTx(async (r) => {
      const task = await requireTask(r, taskId);
      if (task.parentTaskId !== null)
        throw new RecurrenceError('subtask', 'A subtask cannot repeat');
      if (task.recurrence !== null || task.recurrenceParentId !== null) {
        throw new RecurrenceError('already_series', 'The task already repeats');
      }
      const anchor = task.scheduledDate ?? today;
      const rule: Recurrence = { ...parsed.data, generatedThrough: anchor };

      const templateId = await r.tasks.insert({
        title: task.title,
        description: task.description,
        priority: task.priority,
        difficulty: task.difficulty,
        xpOverride: task.xpOverride,
        estimateMinutes: task.estimateMinutes,
        scheduledDate: anchor,
        scheduledTime: task.scheduledDate === null ? null : task.scheduledTime,
        durationMinutes: task.durationMinutes,
        dueDate: task.dueDate,
        goalId: task.goalId,
        milestoneId: task.milestoneId,
        recurrence: serializeRecurrence(rule),
        sortOrder: orderAfter(await r.tasks.maxSortOrder()),
      });
      if (task.tags.length > 0) await r.tasks.setTags(templateId, task.tags);
      await r.tasks.update(taskId, {
        recurrenceParentId: templateId,
        ...(task.scheduledDate === null ? { scheduledDate: anchor } : {}),
      });

      const template = await requireTask(r, templateId);
      const created = await materializeTemplate(r, template, today, weekStart());
      return { templateId, created, rule, before: task };
    });

    bus.emit({ type: 'task.updated', taskId });
    bus.emit({ type: 'recurrence.materialized', created: outcome.created.length });
    if (options.record !== false) {
      undo.push({
        kind: 'task_recurrence',
        params: { title: outcome.before.title },
        undo: async () => {
          await dropSeries(outcome.templateId, taskId, outcome.before);
        },
        redo: async () => {
          await makeRecurring(taskId, outcome.rule, { record: false });
        },
      });
    }
    return repos.inTx((r) =>
      seriesOf(r, { ...outcome.before, recurrenceParentId: outcome.templateId }),
    );
  }

  /** Removes a freshly made series completely (the undo of `makeRecurring`). */
  async function dropSeries(templateId: string, taskId: string, original: Task): Promise<void> {
    await repos.inTx(async (r) => {
      for (const instance of await r.tasks.listInstances(templateId)) {
        if (instance.id !== taskId) await r.tasks.softDelete(instance.id);
      }
      await r.tasks.softDelete(templateId);
      await r.tasks.update(taskId, {
        recurrenceParentId: null,
        scheduledDate: original.scheduledDate,
        scheduledTime: original.scheduledTime,
      });
    });
    bus.emit({ type: 'task.updated', taskId });
    bus.emit({ type: 'recurrence.materialized', created: 0 });
  }

  // ---- "All future instances" -------------------------------------------------------------------

  /** Open instances of the series from `fromDate` on that nobody has touched. */
  async function futureInstances(
    r: Pick<TxRepositories, 'tasks'>,
    templateId: string,
    fromDate: LogicalDate,
  ): Promise<Task[]> {
    return (await r.tasks.listInstances(templateId)).filter(
      (task) => isOpen(task) && task.scheduledDate !== null && task.scheduledDate >= fromDate,
    );
  }

  /**
   * Applies `fields` to the template and to every open instance planned on or after the date of
   * `taskId`, and/or replaces the rule (future untouched instances are re-created from the new
   * rule). The task itself is never deleted.
   */
  async function updateSeries(
    taskId: string,
    change: { fields?: SeriesFields; rule?: RecurrenceInput },
    options: ActionOptions = {},
  ): Promise<SeriesInfo> {
    const today = todayOf();
    const newRule = change.rule ? recurrenceSchema.safeParse(change.rule) : null;
    if (newRule && !newRule.success)
      throw new RecurrenceError('invalid_rule', 'Invalid recurrence rule');

    const result = await repos.inTx(async (r) => {
      const task = await requireTask(r, taskId);
      const { template, rule } = await seriesOf(r, task);
      const fromDate = task.scheduledDate ?? today;
      const affected = await futureInstances(r, template.id, fromDate);
      const touchedIds = new Set<string>([template.id, ...affected.map((t) => t.id)]);
      touchedIds.add(taskId);
      const before = await snapshotOf(r, [...touchedIds]);

      // 1. Field changes go to the template and to the open instances from here on.
      if (change.fields) {
        const { tags, ...columns } = change.fields;
        for (const target of [template, ...affected]) {
          // `update` skips fields that are undefined.
          await r.tasks.update(target.id, columns);
          if (tags) await r.tasks.setTags(target.id, tags);
        }
      }

      // 2. A new rule replaces the untouched future instances.
      let created: string[] = [];
      if (newRule?.success) {
        const removed = affected.filter(
          (t) => t.id !== taskId && isUntouched(t) && t.scheduledDate !== fromDate,
        );
        for (const instance of removed) await r.tasks.softDelete(instance.id);
        // The kept instances (the edited one, touched ones) count against the series; the rest of
        // the calendar is rebuilt from the new rule starting the day after `fromDate`.
        const next: Recurrence = { ...newRule.data, generatedThrough: fromDate };
        await r.tasks.update(template.id, { recurrence: serializeRecurrence(next) });
        const refreshed = await requireTask(r, template.id);
        created = await materializeTemplate(r, refreshed, today, weekStart());
      } else if (rule.mode === 'fixed') {
        created = await materializeTemplate(
          r,
          await requireTask(r, template.id),
          today,
          weekStart(),
        );
      }

      const after = await snapshotOf(r, [...touchedIds, ...created]);
      return { template, before, after, created };
    });

    bus.emit({ type: 'task.updated', taskId });
    bus.emit({ type: 'recurrence.materialized', created: result.created.length });
    if (options.record !== false) {
      undo.push({
        kind: 'task_series',
        params: { title: result.template.title },
        undo: async () => {
          await restoreRows([
            ...result.before,
            // Instances the edit created disappear again.
            ...result.after
              .filter((snap) => !result.before.some((b) => b.task.id === snap.task.id))
              .map((snap) => ({ task: { ...snap.task, deletedAt: clock.now().toISOString() } })),
          ]);
        },
        redo: () => restoreRows(result.after),
      });
    }
    return repos.inTx(async (r) => seriesOf(r, await requireTask(r, taskId)));
  }

  // ---- Stop ------------------------------------------------------------------------------------

  /**
   * Stops a series: the template goes away and so do the untouched instances still ahead. The task
   * the user is looking at (and everything done or started) stays.
   */
  async function stopSeries(taskId: string, options: ActionOptions = {}): Promise<void> {
    const today = todayOf();
    const outcome = await repos.inTx(async (r) => {
      const task = await requireTask(r, taskId);
      const { template } = await seriesOf(r, task);
      const doomed = (await futureInstances(r, template.id, today)).filter(
        (t) => t.id !== taskId && isUntouched(t),
      );
      const before = await snapshotOf(r, [template.id, ...doomed.map((t) => t.id)]);
      for (const instance of doomed) await r.tasks.softDelete(instance.id);
      await r.tasks.softDelete(template.id);
      return { template, before };
    });
    bus.emit({ type: 'task.updated', taskId });
    bus.emit({ type: 'recurrence.materialized', created: 0 });
    if (options.record !== false) {
      undo.push({
        kind: 'task_series',
        params: { title: outcome.template.title },
        undo: () =>
          restoreRows(outcome.before.map((s) => ({ task: { ...s.task, deletedAt: null } }))),
        redo: async () => {
          await repos.inTx(async (r) => {
            for (const snap of outcome.before) await r.tasks.softDelete(snap.task.id);
          });
          bus.emit({ type: 'recurrence.materialized', created: 0 });
        },
      });
    }
  }

  // ---- Lazy materialisation -----------------------------------------------------------------------

  /** Creates the instances every `fixed` series is missing. Called at start-up and each day. */
  async function materialize(): Promise<number> {
    const today = todayOf();
    const created = await repos.inTx((r) => materializeAll(r, today, weekStart()));
    if (created > 0) bus.emit({ type: 'recurrence.materialized', created });
    return created;
  }

  /** The series a task belongs to (as an instance or as the template); `null` if it repeats not. */
  async function getSeries(taskId: string): Promise<SeriesInfo | null> {
    return repos.inTx(async (r) => {
      const task = await r.tasks.get(taskId);
      if (!task || (task.recurrenceParentId === null && task.recurrence === null)) return null;
      try {
        return await seriesOf(r, task);
      } catch {
        return null;
      }
    });
  }

  return { makeRecurring, updateSeries, stopSeries, materialize, getSeries };
}

export type RecurrenceService = ReturnType<typeof createRecurrenceService>;
