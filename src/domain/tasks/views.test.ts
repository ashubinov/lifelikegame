import { describe, expect, it } from 'vitest';
import { makeNode, makeTask } from '@tests/utils/factories';
import {
  buildInbox,
  buildTodayView,
  capacityOverflow,
  groupUpcoming,
  isDuePassed,
  isInbox,
  isOverdue,
  remainingToday,
} from './views';

const TODAY = '2026-11-07';

describe('isOverdue / isDuePassed', () => {
  it('is overdue when planned before today and still open', () => {
    expect(isOverdue(makeTask({ scheduledDate: '2026-11-06' }), TODAY)).toBe(true);
    expect(isOverdue(makeTask({ scheduledDate: TODAY }), TODAY)).toBe(false);
    expect(isOverdue(makeTask({ scheduledDate: '2026-11-06', status: 'done' }), TODAY)).toBe(false);
    expect(isOverdue(makeTask({ scheduledDate: '2026-11-06', status: 'cancelled' }), TODAY)).toBe(
      false,
    );
  });

  it('an undated task with a passed deadline is overdue', () => {
    expect(isOverdue(makeTask({ dueDate: '2026-11-01' }), TODAY)).toBe(true);
    expect(isOverdue(makeTask({ dueDate: TODAY }), TODAY)).toBe(false);
  });

  it('a task planned for today with a passed deadline is not "overdue" but its due chip is', () => {
    const task = makeTask({ scheduledDate: TODAY, dueDate: '2026-11-05' });
    expect(isOverdue(task, TODAY)).toBe(false);
    expect(isDuePassed(task, TODAY)).toBe(true);
    expect(isDuePassed({ ...task, status: 'done' }, TODAY)).toBe(false);
  });
});

describe('isInbox', () => {
  it('needs an open, top-level task with no date and no goal', () => {
    expect(isInbox(makeTask())).toBe(true);
    expect(isInbox(makeTask({ scheduledDate: TODAY }))).toBe(false);
    expect(isInbox(makeTask({ goalId: 'g' }))).toBe(false);
    expect(isInbox(makeTask({ parentTaskId: 'p' }))).toBe(false);
    expect(isInbox(makeTask({ status: 'done' }))).toBe(false);
  });
});

describe('buildTodayView', () => {
  it('splits overdue, today and done-today', () => {
    const open = [
      makeNode({ id: 'late', scheduledDate: '2026-11-05' }),
      makeNode({ id: 'now-b', scheduledDate: TODAY, sortOrder: 2 }),
      makeNode({ id: 'now-a', scheduledDate: TODAY, sortOrder: 1 }),
      makeNode({ id: 'later', scheduledDate: '2026-11-09' }),
      makeNode({ id: 'someday' }),
    ];
    const done = [
      makeNode({
        id: 'd1',
        status: 'done',
        completedAt: '2026-11-07T08:00:00.000Z',
        completedDate: TODAY,
      }),
      makeNode({
        id: 'd2',
        status: 'done',
        completedAt: '2026-11-07T09:00:00.000Z',
        completedDate: TODAY,
      }),
    ];
    const view = buildTodayView(open, done, TODAY);
    expect(view.overdue.map((t) => t.id)).toEqual(['late']);
    expect(view.today.map((t) => t.id)).toEqual(['now-a', 'now-b']); // manual order
    expect(view.doneToday.map((t) => t.id)).toEqual(['d2', 'd1']); // newest first
    expect(view.done).toBe(2);
    expect(view.planned).toBe(4); // 2 open today + 2 finished
  });

  it('sums estimates of the plan (open and finished), not of overdue work', () => {
    const view = buildTodayView(
      [
        makeNode({ scheduledDate: TODAY, estimateMinutes: 60 }),
        makeNode({ scheduledDate: '2026-11-01', estimateMinutes: 500 }),
      ],
      [makeNode({ status: 'done', completedDate: TODAY, estimateMinutes: 30 })],
      TODAY,
    );
    expect(view.plannedMinutes).toBe(90);
  });

  it('orders overdue tasks from the oldest', () => {
    const view = buildTodayView(
      [
        makeNode({ id: 'b', scheduledDate: '2026-11-05' }),
        makeNode({ id: 'a', scheduledDate: '2026-11-01' }),
      ],
      [],
      TODAY,
    );
    expect(view.overdue.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('remainingToday counts overdue plus today', () => {
    const view = buildTodayView(
      [makeNode({ scheduledDate: '2026-11-01' }), makeNode({ scheduledDate: TODAY })],
      [makeNode({ status: 'done', completedDate: TODAY })],
      TODAY,
    );
    expect(remainingToday(view)).toBe(2);
  });
});

describe('groupUpcoming', () => {
  it('groups the next 14 days by date, in order, skipping empty days', () => {
    const groups = groupUpcoming(
      [
        makeNode({ id: 'c', scheduledDate: '2026-11-20' }),
        makeNode({ id: 'a', scheduledDate: '2026-11-08', scheduledTime: '18:00' }),
        makeNode({ id: 'a0', scheduledDate: '2026-11-08', scheduledTime: '09:00' }),
        makeNode({ id: 'a1', scheduledDate: '2026-11-08', sortOrder: 1 }),
        makeNode({ id: 'b', scheduledDate: '2026-11-10' }),
      ],
      TODAY,
    );
    expect(groups.map((g) => g.date)).toEqual(['2026-11-08', '2026-11-10', '2026-11-20']);
    // Time-blocked first (by time), then manual order.
    expect(groups[0]?.tasks.map((t) => t.id)).toEqual(['a0', 'a', 'a1']);
  });

  it('excludes today, the past, undated tasks and anything beyond the window', () => {
    const groups = groupUpcoming(
      [
        makeNode({ scheduledDate: TODAY }),
        makeNode({ scheduledDate: '2026-11-01' }),
        makeNode({}),
        makeNode({ scheduledDate: '2026-11-22' }), // day 15
      ],
      TODAY,
    );
    expect(groups).toEqual([]);
  });

  it('includes the 14th day', () => {
    expect(groupUpcoming([makeNode({ scheduledDate: '2026-11-21' })], TODAY)).toHaveLength(1);
  });
});

describe('buildInbox', () => {
  it('lists undated, goal-less open tasks, newest first', () => {
    const inbox = buildInbox([
      makeNode({ id: 'old', createdAt: '2026-11-01T10:00:00.000Z' }),
      makeNode({ id: 'new', createdAt: '2026-11-05T10:00:00.000Z' }),
      makeNode({ id: 'dated', scheduledDate: TODAY }),
    ]);
    expect(inbox.map((t) => t.id)).toEqual(['new', 'old']);
  });
});

describe('capacityOverflow', () => {
  it('returns the overshoot, never negative', () => {
    expect(capacityOverflow(450, 360)).toBe(90);
    expect(capacityOverflow(300, 360)).toBe(0);
  });
});
