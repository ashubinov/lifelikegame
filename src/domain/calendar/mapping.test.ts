import { describe, expect, it } from 'vitest';
import {
  addMinutes,
  dataRange,
  deadlineToEvent,
  dropToSchedule,
  fromRealDateTime,
  goalDeadlineToEvent,
  habitToEvent,
  milestoneToEvent,
  minutesBetween,
  resizedDuration,
  slotBounds,
  taskToEvent,
  toRealDateTime,
} from './mapping';

const options = { dayStartHour: 4, defaultDurationMinutes: 60, color: '#6b8afd' };

describe('logical ↔ real clock time', () => {
  it('a time before the day start belongs to the next real day', () => {
    expect(toRealDateTime('2026-11-07', '01:00', 4)).toEqual({ date: '2026-11-08', time: '01:00' });
    expect(toRealDateTime('2026-11-07', '03:59', 4)).toEqual({ date: '2026-11-08', time: '03:59' });
    expect(toRealDateTime('2026-11-07', '04:00', 4)).toEqual({ date: '2026-11-07', time: '04:00' });
    expect(toRealDateTime('2026-11-07', '23:30', 4)).toEqual({ date: '2026-11-07', time: '23:30' });
  });

  it('is the inverse of fromRealDateTime', () => {
    for (const time of ['00:00', '01:00', '03:59', '04:00', '12:15', '23:59']) {
      const real = toRealDateTime('2026-11-07', time, 4);
      expect(fromRealDateTime(real.date, real.time, 4)).toEqual({
        scheduledDate: '2026-11-07',
        scheduledTime: time,
      });
    }
  });

  it('with a day start of 0 nothing shifts', () => {
    expect(toRealDateTime('2026-11-07', '00:30', 0)).toEqual({ date: '2026-11-07', time: '00:30' });
    expect(fromRealDateTime('2026-11-07', '00:30', 0)).toEqual({
      scheduledDate: '2026-11-07',
      scheduledTime: '00:30',
    });
  });

  it('works across month and year ends', () => {
    expect(toRealDateTime('2026-12-31', '02:00', 4)).toEqual({ date: '2027-01-01', time: '02:00' });
    expect(fromRealDateTime('2027-01-01', '02:00', 4)).toEqual({
      scheduledDate: '2026-12-31',
      scheduledTime: '02:00',
    });
  });
});

describe('time arithmetic', () => {
  it('adds minutes across midnight', () => {
    expect(addMinutes({ date: '2026-11-07', time: '23:30' }, 90)).toEqual({
      date: '2026-11-08',
      time: '01:00',
    });
    expect(addMinutes({ date: '2026-11-07', time: '00:30' }, -60)).toEqual({
      date: '2026-11-06',
      time: '23:30',
    });
  });

  it('measures the minutes between two moments', () => {
    expect(
      minutesBetween({ date: '2026-11-07', time: '09:00' }, { date: '2026-11-07', time: '10:30' }),
    ).toBe(90);
    expect(
      minutesBetween({ date: '2026-11-07', time: '23:00' }, { date: '2026-11-08', time: '01:00' }),
    ).toBe(120);
  });
});

describe('taskToEvent', () => {
  const task = {
    id: 't1',
    title: 'Read',
    status: 'todo' as const,
    scheduledDate: '2026-11-09',
    scheduledTime: null,
    durationMinutes: null,
    goalId: 'g1',
  };

  it('an untimed task is an all-day event on its date', () => {
    expect(taskToEvent(task, options)).toMatchObject({
      id: 'task:t1',
      kind: 'task',
      start: '2026-11-09',
      end: null,
      allDay: true,
      done: false,
      color: '#6b8afd',
      taskId: 't1',
      goalId: 'g1',
      editable: true,
    });
  });

  it('a timed task spans its duration, or the default block when it has none', () => {
    expect(
      taskToEvent({ ...task, scheduledTime: '09:30', durationMinutes: 45 }, options),
    ).toMatchObject({
      allDay: false,
      start: '2026-11-09T09:30:00',
      end: '2026-11-09T10:15:00',
    });
    expect(taskToEvent({ ...task, scheduledTime: '09:30' }, options)).toMatchObject({
      end: '2026-11-09T10:30:00',
    });
  });

  it('shows real clock time: 01:00 on logical day D is on the next calendar day', () => {
    expect(
      taskToEvent({ ...task, scheduledTime: '01:00', durationMinutes: 30 }, options),
    ).toMatchObject({
      start: '2026-11-10T01:00:00',
      end: '2026-11-10T01:30:00',
    });
  });

  it('marks finished tasks and skips undated ones', () => {
    expect(taskToEvent({ ...task, status: 'done' }, options)?.done).toBe(true);
    expect(taskToEvent({ ...task, scheduledDate: null }, options)).toBeNull();
  });
});

describe('other events', () => {
  it('deadlines, milestones and goal deadlines are read-only all-day markers', () => {
    expect(
      deadlineToEvent({ id: 't', title: 'Pay', dueDate: '2026-11-15', goalId: null }),
    ).toMatchObject({
      id: 'deadline:t',
      kind: 'deadline',
      start: '2026-11-15',
      allDay: true,
      editable: false,
    });
    expect(deadlineToEvent({ id: 't', title: 'Pay', dueDate: null, goalId: null })).toBeNull();
    expect(
      milestoneToEvent(
        { id: 'm', title: 'Beta', dueDate: '2026-11-20', status: 'done', goalId: 'g' },
        '#fff000',
      ),
    ).toMatchObject({ kind: 'milestone', done: true, color: '#fff000', editable: false });
    expect(
      milestoneToEvent(
        { id: 'm', title: 'Beta', dueDate: null, status: 'open', goalId: 'g' },
        null,
      ),
    ).toBeNull();
    expect(
      goalDeadlineToEvent(
        { id: 'g', title: 'Ship', targetDate: '2026-12-01', status: 'active' },
        null,
      ),
    ).toMatchObject({ id: 'goal:g', kind: 'goal', start: '2026-12-01', done: false });
    expect(
      goalDeadlineToEvent({ id: 'g', title: 'Ship', targetDate: null, status: 'active' }, null),
    ).toBeNull();
  });

  it('habit occurrences are overlay events', () => {
    expect(habitToEvent({ id: 'h', title: 'Run', color: null }, '2026-11-09', true)).toMatchObject({
      id: 'habit:h:2026-11-09',
      kind: 'habit',
      habitId: 'h',
      done: true,
      editable: false,
    });
  });
});

describe('drag, drop and resize', () => {
  it('dropping on the all-day row clears the time', () => {
    expect(dropToSchedule({ allDay: true, date: '2026-11-10', time: null }, 4)).toEqual({
      scheduledDate: '2026-11-10',
      scheduledTime: null,
    });
  });

  it('dropping on the time grid stores the logical date of that clock time', () => {
    expect(dropToSchedule({ allDay: false, date: '2026-11-10', time: '14:30' }, 4)).toEqual({
      scheduledDate: '2026-11-10',
      scheduledTime: '14:30',
    });
    // 01:00 on the 10th still belongs to the logical 9th.
    expect(dropToSchedule({ allDay: false, date: '2026-11-10', time: '01:00' }, 4)).toEqual({
      scheduledDate: '2026-11-09',
      scheduledTime: '01:00',
    });
  });

  it('resizing snaps to five minutes and stays within limits', () => {
    const start = { date: '2026-11-10', time: '09:00' };
    expect(resizedDuration(start, { date: '2026-11-10', time: '10:32' })).toBe(90);
    expect(resizedDuration(start, { date: '2026-11-10', time: '09:01' })).toBe(5);
    expect(resizedDuration(start, { date: '2026-11-10', time: '08:00' })).toBe(5);
    expect(resizedDuration(start, { date: '2026-11-12', time: '09:00' })).toBe(1440);
  });
});

describe('view helpers', () => {
  it('widens a visible range by a day on each side', () => {
    expect(dataRange('2026-11-09', '2026-11-16')).toEqual({ from: '2026-11-08', to: '2026-11-17' });
  });

  it('turns visible hours into slot bounds', () => {
    expect(slotBounds(7, 24)).toEqual({ min: '07:00:00', max: '24:00:00' });
    expect(slotBounds(9, 9)).toEqual({ min: '09:00:00', max: '10:00:00' });
    expect(slotBounds(-3, 99)).toEqual({ min: '00:00:00', max: '24:00:00' });
  });
});
