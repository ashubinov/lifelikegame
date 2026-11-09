import { beforeEach, describe, expect, it } from 'vitest';
import { RecurrenceError } from '@/features/tasks/recurrenceService';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

// Today is Saturday 2026-11-07.
beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

const open = () => h.repos.tasks.listOpenTopLevel();
const instances = async (templateId: string) => h.repos.tasks.listInstances(templateId);

async function dailyTask(
  extra: Parameters<Harness['service']['createTask']>[0] = { title: 'Water plants' },
) {
  const task = await h.service.createTask({ scheduledDate: '2026-11-07', ...extra });
  const series = await h.recurrence.makeRecurring(task.id, { freq: 'daily' });
  return { task, series };
}

describe('turning a task into a series', () => {
  it('keeps the task as the first instance and creates a hidden template', async () => {
    const { task, series } = await dailyTask({
      title: 'Water plants',
      difficulty: 'hard',
      tags: ['home'],
    });
    expect(series.template).toMatchObject({
      title: 'Water plants',
      scheduledDate: '2026-11-07',
      recurrenceParentId: null,
    });
    expect(series.rule).toMatchObject({ freq: 'daily', mode: 'fixed' });

    const first = await h.repos.tasks.get(task.id);
    expect(first).toMatchObject({ recurrenceParentId: series.template.id, recurrence: null });

    // The template never shows up in lists; the task and 30 more days of instances do.
    const list = await open();
    expect(list.some((t) => t.id === series.template.id)).toBe(false);
    expect(list).toHaveLength(31);
    expect(await h.repos.tasks.countOpen()).toBe(31);
  });

  it('copies the template fields onto each instance, keeping the deadline distance', async () => {
    const goal = await h.goals.createGoal({ title: 'Garden' });
    const task = await h.service.createTask({
      title: 'Water',
      scheduledDate: '2026-11-07',
      scheduledTime: '09:00',
      durationMinutes: 15,
      estimateMinutes: 15,
      dueDate: '2026-11-09',
      difficulty: 'medium',
      priority: 2,
      goalId: goal.id,
      tags: ['home'],
    });
    const { template } = await h.recurrence.makeRecurring(task.id, { freq: 'daily' });
    const next = (await instances(template.id)).find((t) => t.scheduledDate === '2026-11-09');
    expect(next).toMatchObject({
      title: 'Water',
      scheduledTime: '09:00',
      durationMinutes: 15,
      estimateMinutes: 15,
      dueDate: '2026-11-11',
      difficulty: 'medium',
      priority: 2,
      goalId: goal.id,
      source: 'recurrence',
      tags: ['home'],
      status: 'todo',
    });
  });

  it('materialises only the rule days (weekly on Monday and Wednesday)', async () => {
    const task = await h.service.createTask({ title: 'Gym', scheduledDate: '2026-11-09' }); // Monday
    const { template } = await h.recurrence.makeRecurring(task.id, {
      freq: 'weekly',
      byWeekday: [1, 3],
    });
    const dates = (await instances(template.id)).map((t) => t.scheduledDate);
    expect(dates.slice(0, 5)).toEqual([
      '2026-11-09',
      '2026-11-11',
      '2026-11-16',
      '2026-11-18',
      '2026-11-23',
    ]);
  });

  it('gives a task without a date today as its anchor', async () => {
    const task = await h.service.createTask({ title: 'Plan', scheduledDate: null });
    const { template } = await h.recurrence.makeRecurring(task.id, { freq: 'weekly' });
    expect(template.scheduledDate).toBe('2026-11-07');
    expect((await h.repos.tasks.get(task.id))?.scheduledDate).toBe('2026-11-07');
  });

  it('refuses subtasks, tasks that already repeat and nonsense rules', async () => {
    const parent = await h.service.createTask({ title: 'p', scheduledDate: '2026-11-07' });
    const sub = await h.service.createTask({ title: 's', parentTaskId: parent.id });
    await expect(h.recurrence.makeRecurring(sub.id, { freq: 'daily' })).rejects.toMatchObject({
      code: 'subtask',
    });
    await h.recurrence.makeRecurring(parent.id, { freq: 'daily' });
    await expect(h.recurrence.makeRecurring(parent.id, { freq: 'weekly' })).rejects.toMatchObject({
      code: 'already_series',
    });
    const other = await h.service.createTask({ title: 'o', scheduledDate: '2026-11-07' });
    await expect(
      h.recurrence.makeRecurring(other.id, { freq: 'daily', interval: 0 }),
    ).rejects.toBeInstanceOf(RecurrenceError);
  });

  it('can be undone completely and redone', async () => {
    const { task, series } = await dailyTask();
    await h.undo.undo();
    expect(await open()).toHaveLength(1);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({ recurrenceParentId: null });
    expect(await h.repos.tasks.listTemplates()).toEqual([]);
    await h.undo.redo();
    expect(await open()).toHaveLength(31);
    expect(series.template.id).not.toBe((await h.repos.tasks.listTemplates())[0]?.id);
  });

  it('does not count the template in a goal’s progress statistics', async () => {
    const goal = await h.goals.createGoal({ title: 'Garden' });
    const { series } = await dailyTask({ title: 'Water', goalId: goal.id });
    const total = (await h.repos.goals.taskStatRows()).reduce((sum, row) => sum + row.count, 0);
    expect(total).toBe(31);
    expect(series.template.goalId).toBe(goal.id);
  });
});

describe('lazy materialisation', () => {
  it('tops the calendar up as days pass, without duplicates', async () => {
    const { series } = await dailyTask();
    h.clock.advanceDays(10);
    expect(await h.recurrence.materialize()).toBe(10);
    expect(await h.recurrence.materialize()).toBe(0);
    const dates = (await instances(series.template.id)).map((t) => t.scheduledDate);
    expect(dates.at(-1)).toBe('2026-12-17');
    expect(new Set(dates).size).toBe(dates.length);
  });

  it('does not bring back an instance the user deleted', async () => {
    const { series } = await dailyTask();
    const doomed = (await instances(series.template.id)).find(
      (t) => t.scheduledDate === '2026-11-10',
    );
    await h.service.deleteTask(doomed?.id ?? '');
    h.clock.advanceDays(3);
    await h.recurrence.materialize();
    const dates = (await instances(series.template.id)).map((t) => t.scheduledDate);
    expect(dates).not.toContain('2026-11-10');
  });

  it('DayRollover tops series up once per day', async () => {
    const { series } = await dailyTask();
    h.clock.advanceDays(2);
    await h.rollover.check();
    const dates = (await instances(series.template.id)).map((t) => t.scheduledDate);
    expect(dates.at(-1)).toBe('2026-12-09');
    expect(h.eventsOf('recurrence.materialized').length).toBeGreaterThan(0);
  });

  it('stops at `until` and `count`', async () => {
    const a = await h.service.createTask({ title: 'a', scheduledDate: '2026-11-07' });
    const until = await h.recurrence.makeRecurring(a.id, { freq: 'daily', until: '2026-11-10' });
    expect((await instances(until.template.id)).map((t) => t.scheduledDate)).toEqual([
      '2026-11-07',
      '2026-11-08',
      '2026-11-09',
      '2026-11-10',
    ]);
    const b = await h.service.createTask({ title: 'b', scheduledDate: '2026-11-07' });
    const count = await h.recurrence.makeRecurring(b.id, { freq: 'daily', count: 3 });
    expect(await instances(count.template.id)).toHaveLength(3);
  });
});

describe('completing instances', () => {
  it('a fixed-series instance earns normal XP and creates nothing', async () => {
    const { task, series } = await dailyTask({ title: 'Water', difficulty: 'medium' });
    const before = (await instances(series.template.id)).length;
    const result = await h.service.completeTask(task.id);
    expect(result.xp).toBe(20);
    expect((await instances(series.template.id)).length).toBe(before);
  });

  it('after_completion: finishing creates the next instance an interval later', async () => {
    const task = await h.service.createTask({
      title: 'Change filter',
      scheduledDate: '2026-11-07',
    });
    const { template } = await h.recurrence.makeRecurring(task.id, {
      freq: 'daily',
      interval: 3,
      mode: 'after_completion',
    });
    expect(await instances(template.id)).toHaveLength(1); // nothing materialised ahead

    await h.service.completeTask(task.id);
    const all = await instances(template.id);
    expect(all).toHaveLength(2);
    const next = all.find((t) => t.id !== task.id);
    expect(next).toMatchObject({
      scheduledDate: '2026-11-10',
      status: 'todo',
      source: 'recurrence',
    });
    expect(h.eventsOf('task.created').some((e) => e.taskId === next?.id)).toBe(true);

    // The cycle counts from the day it was finished, not from the planned day.
    h.clock.advanceDays(5);
    await h.service.completeTask(next?.id ?? '');
    const third = (await instances(template.id)).find((t) => t.scheduledDate === '2026-11-15');
    expect(third).toBeDefined();
  });

  it('after_completion: re-opening withdraws the follow-up, finishing again recreates it', async () => {
    const task = await h.service.createTask({
      title: 'Change filter',
      scheduledDate: '2026-11-07',
    });
    const { template } = await h.recurrence.makeRecurring(task.id, {
      freq: 'weekly',
      mode: 'after_completion',
    });
    await h.service.completeTask(task.id);
    expect(await instances(template.id)).toHaveLength(2);
    await h.service.uncompleteTask(task.id);
    expect((await instances(template.id)).map((t) => t.id)).toEqual([task.id]);
    await h.service.completeTask(task.id);
    expect(await instances(template.id)).toHaveLength(2);

    // Undo of the completion goes through the same path.
    await h.undo.undo();
    expect(await instances(template.id)).toHaveLength(1);
  });

  it('after_completion: a follow-up somebody already started is left alone', async () => {
    const task = await h.service.createTask({ title: 't', scheduledDate: '2026-11-07' });
    const { template } = await h.recurrence.makeRecurring(task.id, {
      freq: 'daily',
      mode: 'after_completion',
    });
    await h.service.completeTask(task.id);
    const next = (await instances(template.id)).find((t) => t.id !== task.id);
    await h.service.setStatus(next?.id ?? '', 'in_progress');
    await h.service.uncompleteTask(task.id);
    expect(await instances(template.id)).toHaveLength(2);
  });

  it('after_completion respects `count` and `until`', async () => {
    const a = await h.service.createTask({ title: 'a', scheduledDate: '2026-11-07' });
    const counted = await h.recurrence.makeRecurring(a.id, {
      freq: 'daily',
      mode: 'after_completion',
      count: 2,
    });
    await h.service.completeTask(a.id);
    const second = (await instances(counted.template.id)).find((t) => t.id !== a.id);
    await h.service.completeTask(second?.id ?? '');
    expect(await instances(counted.template.id)).toHaveLength(2);

    const b = await h.service.createTask({ title: 'b', scheduledDate: '2026-11-07' });
    const limited = await h.recurrence.makeRecurring(b.id, {
      freq: 'daily',
      mode: 'after_completion',
      until: '2026-11-07',
    });
    await h.service.completeTask(b.id);
    expect(await instances(limited.template.id)).toHaveLength(1);
  });
});

describe('rollover and recurring instances', () => {
  it('a missed fixed instance stays on its day instead of piling onto today', async () => {
    const { series } = await dailyTask();
    h.clock.advanceDays(1); // 8 Nov 12:00 → 7 Nov closes
    await h.rollover.check();
    const seventh = (await instances(series.template.id)).find(
      (t) => t.scheduledDate === '2026-11-07',
    );
    expect(seventh).toMatchObject({ status: 'todo', rolloverCount: 0 });
  });

  it('an after_completion instance rolls over like any task', async () => {
    const task = await h.service.createTask({ title: 'Filter', scheduledDate: '2026-11-07' });
    await h.recurrence.makeRecurring(task.id, { freq: 'weekly', mode: 'after_completion' });
    h.clock.advanceDays(1);
    await h.rollover.check();
    expect(await h.repos.tasks.get(task.id)).toMatchObject({
      scheduledDate: '2026-11-08',
      rolloverCount: 1,
    });
  });
});

describe('editing the series ("all future instances")', () => {
  it('changes the template and the open instances from this one on, not the finished ones', async () => {
    const { task, series } = await dailyTask({ title: 'Water', difficulty: 'easy' });
    await h.service.completeTask(task.id);
    const second = (await instances(series.template.id)).find(
      (t) => t.scheduledDate === '2026-11-08',
    );

    await h.recurrence.updateSeries(second?.id ?? '', {
      fields: { title: 'Water the herbs', difficulty: 'hard', tags: ['garden'] },
    });
    const all = await instances(series.template.id);
    expect(all.find((t) => t.id === task.id)).toMatchObject({ title: 'Water', status: 'done' });
    for (const instance of all.filter((t) => t.id !== task.id)) {
      expect(instance).toMatchObject({
        title: 'Water the herbs',
        difficulty: 'hard',
        tags: ['garden'],
      });
    }
    expect((await h.repos.tasks.get(series.template.id))?.title).toBe('Water the herbs');

    // Instances created later use the new template.
    h.clock.advanceDays(2);
    await h.recurrence.materialize();
    const latest = (await instances(series.template.id)).at(-1);
    expect(latest?.title).toBe('Water the herbs');
  });

  it('undo and redo bring the fields back and forth', async () => {
    const { task, series } = await dailyTask({ title: 'Water' });
    await h.recurrence.updateSeries(task.id, { fields: { title: 'Changed' } });
    await h.undo.undo();
    expect((await instances(series.template.id)).every((t) => t.title === 'Water')).toBe(true);
    await h.undo.redo();
    expect((await instances(series.template.id)).every((t) => t.title === 'Changed')).toBe(true);
  });

  it('a new rule replaces the untouched future instances', async () => {
    const task = await h.service.createTask({ title: 'Gym', scheduledDate: '2026-11-09' }); // Monday
    const { template } = await h.recurrence.makeRecurring(task.id, { freq: 'daily' });
    expect(await instances(template.id)).toHaveLength(29);

    await h.recurrence.updateSeries(task.id, { rule: { freq: 'weekly', byWeekday: [1] } });
    const dates = (await instances(template.id)).map((t) => t.scheduledDate);
    expect(dates.slice(0, 4)).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);

    await h.undo.undo();
    expect(await instances(template.id)).toHaveLength(29);
    await h.undo.redo();
    expect((await instances(template.id)).map((t) => t.scheduledDate).slice(0, 2)).toEqual([
      '2026-11-09',
      '2026-11-16',
    ]);
  });

  it('a new rule keeps instances the user already started or finished', async () => {
    const { task, series } = await dailyTask();
    await h.service.completeTask(task.id);
    const tomorrow = (await instances(series.template.id)).find(
      (t) => t.scheduledDate === '2026-11-08',
    );
    await h.service.setStatus(tomorrow?.id ?? '', 'in_progress');
    await h.recurrence.updateSeries(tomorrow?.id ?? '', {
      rule: { freq: 'weekly', byWeekday: [1] },
    });
    const dates = (await instances(series.template.id)).map((t) => t.scheduledDate);
    expect(dates).toContain('2026-11-07'); // done
    expect(dates).toContain('2026-11-08'); // in progress
    expect(dates).toContain('2026-11-09'); // the new Monday
    expect(dates).not.toContain('2026-11-10');
  });
});

describe('stopping a series', () => {
  it('removes the template and the untouched future instances, keeps the rest', async () => {
    const { task, series } = await dailyTask();
    await h.service.completeTask(task.id);
    await h.recurrence.stopSeries(task.id);
    expect(await h.repos.tasks.listTemplates()).toEqual([]);
    expect((await instances(series.template.id)).map((t) => t.id)).toEqual([task.id]);
    expect(await h.repos.tasks.get(task.id)).toMatchObject({ status: 'done' });
    expect(await open()).toEqual([]);
  });

  it('can be undone', async () => {
    const { task, series } = await dailyTask();
    await h.recurrence.stopSeries(task.id);
    expect(await open()).toHaveLength(1);
    await h.undo.undo();
    expect(await open()).toHaveLength(31);
    expect((await h.repos.tasks.listTemplates())[0]?.id).toBe(series.template.id);
  });

  it('a stopped series is not materialised any more', async () => {
    const { task } = await dailyTask();
    await h.recurrence.stopSeries(task.id);
    h.clock.advanceDays(5);
    expect(await h.recurrence.materialize()).toBe(0);
  });

  it('reports whether a task belongs to a series', async () => {
    const { task, series } = await dailyTask();
    expect((await h.recurrence.getSeries(task.id))?.template.id).toBe(series.template.id);
    expect((await h.recurrence.getSeries(series.template.id))?.rule.freq).toBe('daily');
    const plain = await h.service.createTask({ title: 'plain' });
    expect(await h.recurrence.getSeries(plain.id)).toBeNull();
  });
});
