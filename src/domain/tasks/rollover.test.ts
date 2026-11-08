import { describe, expect, it } from 'vitest';
import { makeTask } from '@tests/utils/factories';
import { closableDates, planRollover } from './rollover';

describe('closableDates', () => {
  it('closes everything after the last closure up to yesterday', () => {
    expect(
      closableDates({ lastClosed: '2026-11-03', firstDay: '2026-10-01', today: '2026-11-07' }),
    ).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
  });

  it('starts at the first day of the installation when nothing was ever closed', () => {
    expect(
      closableDates({ lastClosed: null, firstDay: '2026-11-05', today: '2026-11-07' }),
    ).toEqual(['2026-11-05', '2026-11-06']);
  });

  it('has nothing to close when yesterday is already closed or the install is today', () => {
    expect(
      closableDates({ lastClosed: '2026-11-06', firstDay: '2026-10-01', today: '2026-11-07' }),
    ).toEqual([]);
    expect(
      closableDates({ lastClosed: null, firstDay: '2026-11-07', today: '2026-11-07' }),
    ).toEqual([]);
  });

  it('copes with a clock that moved backwards (last closure in the future)', () => {
    expect(
      closableDates({ lastClosed: '2026-11-20', firstDay: '2026-10-01', today: '2026-11-07' }),
    ).toEqual([]);
  });

  it('keeps only the most recent days after a very long absence', () => {
    const dates = closableDates({
      lastClosed: '2020-01-01',
      firstDay: '2020-01-01',
      today: '2026-11-07',
      maxDays: 3,
    });
    expect(dates).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
  });

  it('crosses month and year ends', () => {
    expect(
      closableDates({ lastClosed: '2026-12-30', firstDay: '2026-12-01', today: '2027-01-02' }),
    ).toEqual(['2026-12-31', '2027-01-01']);
  });
});

describe('planRollover', () => {
  const closed = '2026-11-06';

  it('moves unfinished tasks planned for the closed day (or earlier) to the next day', () => {
    const moves = planRollover(
      [
        makeTask({ id: 'a', scheduledDate: '2026-11-06' }),
        makeTask({ id: 'b', scheduledDate: '2026-11-02', rolloverCount: 2 }),
      ],
      closed,
      'move_to_today',
    );
    expect(moves).toEqual([
      { taskId: 'a', from: '2026-11-06', to: '2026-11-07', rolloverCount: 1 },
      { taskId: 'b', from: '2026-11-02', to: '2026-11-07', rolloverCount: 3 },
    ]);
  });

  it('leaves finished, cancelled, deleted, future, undated and template tasks alone', () => {
    const moves = planRollover(
      [
        makeTask({ scheduledDate: closed, status: 'done' }),
        makeTask({ scheduledDate: closed, status: 'cancelled' }),
        makeTask({ scheduledDate: closed, deletedAt: '2026-11-06T10:00:00.000Z' }),
        makeTask({ scheduledDate: '2026-11-07' }),
        makeTask({}),
        makeTask({ scheduledDate: closed, recurrence: '{"freq":"daily"}' }),
      ],
      closed,
      'move_to_today',
    );
    expect(moves).toEqual([]);
  });

  it('moves in-progress tasks too', () => {
    const moves = planRollover(
      [makeTask({ scheduledDate: closed, status: 'in_progress' })],
      closed,
      'move_to_today',
    );
    expect(moves).toHaveLength(1);
  });

  it('keep_overdue moves nothing', () => {
    expect(planRollover([makeTask({ scheduledDate: closed })], closed, 'keep_overdue')).toEqual([]);
  });
});
