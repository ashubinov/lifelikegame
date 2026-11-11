import { beforeEach, describe, expect, it } from 'vitest';
import { createScheduler, type Scheduler } from '@/services/scheduler';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;
let scheduler: Scheduler;
let shown: { id: string; title: string; body: string }[];
let pausedUntil: Date | null;

const t = (key: string, options?: Record<string, unknown>): string =>
  options ? `${key}:${JSON.stringify(options)}` : key;

beforeEach(() => {
  // 09:00 UTC; quiet hours 23:00–08:00 UTC.
  h = createHarness('2026-11-11T09:00:00.000Z', {
    'notifications.morning_plan': false,
    'notifications.evening_review': false,
    'notifications.weekly_review': false,
    'notifications.streak_at_risk': false,
    'notifications.deadline_reminder': false,
  });
  shown = [];
  pausedUntil = null;
  scheduler = createScheduler({
    repos: h.repos,
    clock: h.clock,
    getSettings: () => h.settings,
    timeZone: 'UTC',
    bus: h.bus,
    t,
    notify: (input) => {
      shown.push(input);
      return Promise.resolve(true);
    },
    pausedUntil: () => pausedUntil,
  });
});

async function run(): Promise<void> {
  await scheduler.sync();
  await scheduler.tick();
}

describe('reminder scheduler', () => {
  it('fires a task reminder at time − lead, exactly once', async () => {
    await h.service.createTask({
      title: 'Звонок',
      scheduledDate: '2026-11-11',
      scheduledTime: '12:00',
    });
    await run();
    expect(shown).toEqual([]);
    h.clock.setTime('2026-11-11T11:50:00.000Z');
    await run();
    expect(shown.map((n) => n.title)).toEqual(['Звонок']);
    await run();
    h.clock.setTime('2026-11-11T11:55:00.000Z');
    await run();
    expect(shown).toHaveLength(1);
  });

  it('removes the reminder when the task is done before its time', async () => {
    const task = await h.service.createTask({
      title: 'x',
      scheduledDate: '2026-11-11',
      scheduledTime: '12:00',
    });
    await run();
    await h.service.completeTask(task.id);
    h.clock.setTime('2026-11-11T11:50:00.000Z');
    await run();
    expect(shown).toEqual([]);
  });

  it('skips reminders missed by more than 15 minutes (the app was closed)', async () => {
    await h.service.createTask({
      title: 'late',
      scheduledDate: '2026-11-11',
      scheduledTime: '12:00',
    });
    await scheduler.sync();
    h.clock.setTime('2026-11-11T12:10:00.000Z'); // 20 min after 11:50
    await scheduler.tick();
    expect(shown).toEqual([]);
    const all = h.t.raw.prepare('SELECT status FROM reminders').all();
    expect(all).toEqual([{ status: 'skipped' }]);
  });

  it('holds habit reminders during quiet hours and delivers them after, unless logged', async () => {
    const habit = await h.habits.createHabit({ title: 'Медитация', startDate: '2026-11-01' });
    await h.habits.updateHabit(habit.id, { reminderTime: '07:00' });
    h.clock.setTime('2026-11-12T06:00:00.000Z');
    await run();
    h.clock.setTime('2026-11-12T07:05:00.000Z'); // due, but quiet hours
    await run();
    expect(shown).toEqual([]);
    h.clock.setTime('2026-11-12T08:01:00.000Z');
    await run();
    expect(shown.map((n) => n.title)).toEqual(['Медитация']);

    // The next day it is logged before the reminder is delivered: nothing is shown.
    shown = [];
    h.clock.setTime('2026-11-13T06:00:00.000Z');
    await run();
    await h.habits.logHabit(habit.id, '2026-11-13');
    h.clock.setTime('2026-11-13T08:01:00.000Z');
    await run();
    expect(shown).toEqual([]);
  });

  it('a pause holds reminders like quiet hours', async () => {
    await h.service.createTask({ title: 'p', scheduledDate: '2026-11-11', scheduledTime: '12:00' });
    pausedUntil = new Date('2026-11-11T12:15:00.000Z');
    h.clock.setTime('2026-11-11T11:50:00.000Z');
    await run();
    expect(shown).toEqual([]);
    h.clock.setTime('2026-11-11T12:16:00.000Z');
    await run();
    expect(shown.map((n) => n.title)).toEqual(['p']);
  });

  it('snoozed reminders come back at the snooze time', async () => {
    await h.service.createTask({ title: 's', scheduledDate: '2026-11-11', scheduledTime: '12:00' });
    h.clock.setTime('2026-11-11T11:50:00.000Z');
    await run();
    const [first] = shown;
    expect(first).toBeDefined();
    await scheduler.snooze(first?.id ?? '', 'snooze:10');
    h.clock.setTime('2026-11-11T11:55:00.000Z');
    await run();
    expect(shown).toHaveLength(1);
    h.clock.setTime('2026-11-11T12:00:30.000Z');
    await run();
    expect(shown).toHaveLength(2);
  });

  it("the morning plan counts today's tasks and is dropped when there are none", async () => {
    h.configure({ 'notifications.morning_plan': true });
    h.clock.setTime('2026-11-11T08:59:00.000Z');
    await run();
    h.clock.setTime('2026-11-11T09:00:30.000Z');
    await run();
    expect(shown).toEqual([]);
    await h.service.createTask({ title: 'a', scheduledDate: '2026-11-12' });
    h.clock.setTime('2026-11-12T09:00:30.000Z');
    await run();
    expect(shown.map((n) => n.body)).toEqual(['shell:notify.morning_body:{"count":1}']);
  });
});
