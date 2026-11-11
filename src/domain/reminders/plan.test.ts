import { describe, expect, it } from 'vitest';
import { defaultSettings } from '@/domain/settings/schema';
import {
  decideDelivery,
  instantOn,
  isInQuietHours,
  planReminders,
  quietWindowEnd,
  type PlanInput,
} from './plan';

const s = defaultSettings();
const base: PlanInput = {
  today: '2026-11-11',
  timeZone: 'Europe/Moscow', // UTC+3, no DST
  settings: s,
  weeklyDay: 7,
  tasks: [],
  habits: [],
};

describe('planReminders', () => {
  it('puts a task reminder lead minutes before its time', () => {
    const plan = planReminders({
      ...base,
      tasks: [
        {
          id: 't1',
          title: 'Call',
          scheduledDate: '2026-11-11',
          scheduledTime: '15:00',
          dueDate: null,
        },
        {
          id: 't2',
          title: 'No time',
          scheduledDate: '2026-11-11',
          scheduledTime: null,
          dueDate: null,
        },
        {
          id: 't3',
          title: 'Far',
          scheduledDate: '2026-12-01',
          scheduledTime: '09:00',
          dueDate: null,
        },
      ],
    });
    const tasks = plan.filter((r) => r.kind === 'task_time');
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.fireAt.toISOString()).toBe('2026-11-11T11:50:00.000Z'); // 14:50 MSK
    expect(tasks[0]?.entityId).toBe('t1');
  });

  it('reminds of a deadline the day before and on the day, at 10:00', () => {
    const plan = planReminders({
      ...base,
      tasks: [
        {
          id: 'd',
          title: 'Report',
          scheduledDate: null,
          scheduledTime: null,
          dueDate: '2026-11-12',
        },
      ],
    }).filter((r) => r.kind === 'deadline');
    expect(plan.map((r) => r.fireAt.toISOString())).toEqual([
      '2026-11-11T07:00:00.000Z',
      '2026-11-12T07:00:00.000Z',
    ]);
    expect(new Set(plan.map((r) => r.dedupeKey)).size).toBe(2);
  });

  it('plans habits only on their scheduled days and only with a reminder time', () => {
    const plan = planReminders({
      ...base,
      habits: [
        {
          id: 'h1',
          title: 'Run',
          reminderTime: '07:30',
          schedule: { type: 'weekdays', days: [3] },
          startDate: '2026-01-01',
        },
        {
          id: 'h2',
          title: 'Read',
          reminderTime: null,
          schedule: { type: 'daily' },
          startDate: '2026-01-01',
        },
      ],
    }).filter((r) => r.kind === 'habit');
    // 2026-11-11 is the only Wednesday in [10th, 13th].
    expect(plan.map((r) => r.date)).toEqual(['2026-11-11']);
  });

  it('daily kinds follow their toggles; the weekly review only on its day', () => {
    const plan = planReminders(base);
    const kinds = (k: string) => plan.filter((r) => r.kind === k).map((r) => r.date);
    expect(kinds('morning_plan')).toEqual(['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']);
    expect(kinds('weekly_review')).toEqual([]); // no Sunday in the window
    const sunday = planReminders({ ...base, today: '2026-11-15' });
    expect(sunday.filter((r) => r.kind === 'weekly_review').map((r) => r.date)).toEqual([
      '2026-11-15',
    ]);
    const off = planReminders({ ...base, settings: { ...s, 'notifications.morning_plan': false } });
    expect(off.some((r) => r.kind === 'morning_plan')).toBe(false);
    // Keys are unique.
    expect(new Set(plan.map((r) => r.dedupeKey)).size).toBe(plan.length);
  });

  it('a time before the day-start hour belongs to the night after the logical date', () => {
    expect(instantOn('2026-11-11', '01:30', 4, 'UTC').toISOString()).toBe(
      '2026-11-12T01:30:00.000Z',
    );
    expect(instantOn('2026-11-11', '09:00', 4, 'UTC').toISOString()).toBe(
      '2026-11-11T09:00:00.000Z',
    );
  });
});

describe('quiet hours and delivery', () => {
  const quiet = { enabled: true, start: '23:00', end: '08:00' };
  const ctx = (iso: string, pausedUntil: Date | null = null) => ({
    now: new Date(iso),
    timeZone: 'UTC',
    quiet,
    pausedUntil,
  });
  const r = (fire: string, stale: string) => ({ fireAt: new Date(fire), staleAt: new Date(stale) });

  it('detects windows across midnight', () => {
    expect(isInQuietHours(new Date('2026-11-11T23:30:00Z'), 'UTC', '23:00', '08:00')).toBe(true);
    expect(isInQuietHours(new Date('2026-11-11T07:59:00Z'), 'UTC', '23:00', '08:00')).toBe(true);
    expect(isInQuietHours(new Date('2026-11-11T08:00:00Z'), 'UTC', '23:00', '08:00')).toBe(false);
    expect(isInQuietHours(new Date('2026-11-11T13:00:00Z'), 'UTC', '12:00', '14:00')).toBe(true);
    expect(isInQuietHours(new Date('2026-11-11T13:00:00Z'), 'UTC', '12:00', '12:00')).toBe(false);
    expect(quietWindowEnd(new Date('2026-11-11T23:30:00Z'), 'UTC', '08:00').toISOString()).toBe(
      '2026-11-12T08:00:00.000Z',
    );
  });

  it('waits, delivers on time, and skips reminders missed by more than 15 minutes', () => {
    const rem = r('2026-11-11T12:00:00Z', '2026-11-12T04:00:00Z');
    expect(decideDelivery(rem, ctx('2026-11-11T11:59:00Z'))).toBe('wait');
    expect(decideDelivery(rem, ctx('2026-11-11T12:14:00Z'))).toBe('deliver');
    expect(decideDelivery(rem, ctx('2026-11-11T12:16:00Z'))).toBe('skip');
  });

  it('holds during quiet hours, then delivers if still relevant or drops if stale', () => {
    const fresh = r('2026-11-11T07:30:00Z', '2026-11-12T04:00:00Z');
    expect(decideDelivery(fresh, ctx('2026-11-11T07:45:00Z'))).toBe('hold');
    expect(decideDelivery(fresh, ctx('2026-11-11T09:00:00Z'))).toBe('deliver');
    const stale = r('2026-11-11T23:30:00Z', '2026-11-12T00:00:00Z');
    expect(decideDelivery(stale, ctx('2026-11-12T08:05:00Z'))).toBe('drop');
  });

  it('a pause holds like quiet hours', () => {
    const rem = r('2026-11-11T12:00:00Z', '2026-11-12T04:00:00Z');
    const until = new Date('2026-11-11T13:00:00Z');
    expect(decideDelivery(rem, ctx('2026-11-11T12:30:00Z', until))).toBe('hold');
    expect(decideDelivery(rem, ctx('2026-11-11T13:10:00Z', until))).toBe('deliver');
  });
});
