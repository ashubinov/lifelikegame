import { describe, expect, it } from 'vitest';
import { FakeClock } from '@tests/utils/FakeClock';
import {
  addDays,
  addMonths,
  diffDays,
  endOfWeek,
  getLogicalDate,
  isLogicalDate,
  isoWeekday,
  logicalDayBounds,
  makeLogicalDate,
  startOfWeek,
} from './time';

describe('isLogicalDate', () => {
  it('accepts real calendar dates', () => {
    expect(isLogicalDate('2026-11-07')).toBe(true);
    expect(isLogicalDate('2028-02-29')).toBe(true);
  });

  it('rejects malformed and impossible dates', () => {
    expect(isLogicalDate('2026-02-30')).toBe(false);
    expect(isLogicalDate('2027-02-29')).toBe(false);
    expect(isLogicalDate('2026-13-01')).toBe(false);
    expect(isLogicalDate('2026-1-1')).toBe(false);
    expect(isLogicalDate('')).toBe(false);
  });
});

describe('calendar arithmetic', () => {
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-11-07', 1)).toBe('2026-11-08');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-11-07', 0)).toBe('2026-11-07');
  });

  it('computes signed day differences', () => {
    expect(diffDays('2026-11-07', '2026-11-10')).toBe(3);
    expect(diffDays('2026-11-10', '2026-11-07')).toBe(-3);
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
    expect(diffDays('2026-11-07', '2026-11-07')).toBe(0);
  });

  it('throws on invalid input instead of producing garbage', () => {
    expect(() => addDays('nope', 1)).toThrow(RangeError);
    expect(() => diffDays('2026-02-30', '2026-03-01')).toThrow(RangeError);
  });

  it('returns ISO weekdays (Mon=1 … Sun=7)', () => {
    expect(isoWeekday('2026-11-07')).toBe(6); // Saturday
    expect(isoWeekday('2026-11-08')).toBe(7); // Sunday
    expect(isoWeekday('2026-11-09')).toBe(1); // Monday
  });

  it('finds the week start for each convention', () => {
    // 2026-11-07 is a Saturday.
    expect(startOfWeek('2026-11-07', 'monday')).toBe('2026-11-02');
    expect(startOfWeek('2026-11-07', 'sunday')).toBe('2026-11-01');
    expect(startOfWeek('2026-11-07', 'saturday')).toBe('2026-11-07');
    // A Monday/Sunday that is itself the first day stays put.
    expect(startOfWeek('2026-11-09', 'monday')).toBe('2026-11-09');
    expect(startOfWeek('2026-11-08', 'sunday')).toBe('2026-11-08');
    // Sunday belongs to the *previous* week when weeks start on Monday.
    expect(startOfWeek('2026-11-08', 'monday')).toBe('2026-11-02');
  });

  it('finds the week end', () => {
    expect(endOfWeek('2026-11-07', 'monday')).toBe('2026-11-08');
    expect(endOfWeek('2026-11-07', 'sunday')).toBe('2026-11-07');
  });
});

describe('getLogicalDate (day boundary)', () => {
  const tz = 'Europe/Moscow'; // UTC+3, no DST

  it('counts a completion at 01:30 for the previous logical date', () => {
    const clock = new FakeClock('2026-11-08T01:30:00+03:00');
    expect(getLogicalDate(clock.now(), 4, tz)).toBe('2026-11-07');
  });

  it('rolls over exactly at the day-start hour', () => {
    expect(getLogicalDate(new Date('2026-11-08T03:59:59.999+03:00'), 4, tz)).toBe('2026-11-07');
    expect(getLogicalDate(new Date('2026-11-08T04:00:00.000+03:00'), 4, tz)).toBe('2026-11-08');
  });

  it('behaves like a normal calendar day when dayStartHour is 0', () => {
    expect(getLogicalDate(new Date('2026-11-08T00:00:00+03:00'), 0, tz)).toBe('2026-11-08');
    expect(getLogicalDate(new Date('2026-11-07T23:59:59+03:00'), 0, tz)).toBe('2026-11-07');
  });

  it('uses the wall clock of the requested time zone, not the machine', () => {
    const instant = new Date('2026-11-07T23:30:00Z');
    expect(getLogicalDate(instant, 4, 'UTC')).toBe('2026-11-07');
    expect(getLogicalDate(instant, 4, 'Europe/Moscow')).toBe('2026-11-07'); // 02:30 on the 8th
    expect(getLogicalDate(instant, 4, 'Asia/Tokyo')).toBe('2026-11-08'); // 08:30 on the 8th
    expect(getLogicalDate(instant, 0, 'Asia/Tokyo')).toBe('2026-11-08');
    expect(getLogicalDate(instant, 0, 'Europe/Moscow')).toBe('2026-11-08');
  });

  it('crosses month and year boundaries', () => {
    expect(getLogicalDate(new Date('2027-01-01T02:00:00Z'), 4, 'UTC')).toBe('2026-12-31');
    expect(getLogicalDate(new Date('2026-03-01T01:00:00Z'), 4, 'UTC')).toBe('2026-02-28');
  });

  it('rejects an invalid day-start hour', () => {
    const now = new Date('2026-11-07T12:00:00Z');
    expect(() => getLogicalDate(now, 24, 'UTC')).toThrow(RangeError);
    expect(() => getLogicalDate(now, -1, 'UTC')).toThrow(RangeError);
    expect(() => getLogicalDate(now, 1.5, 'UTC')).toThrow(RangeError);
  });

  it('is DST-safe: the wall clock decides, not elapsed hours', () => {
    // US spring-forward: 2026-03-08 02:00 EST jumps to 03:00 EDT.
    // 03:30 EDT is 07:30Z; with dayStartHour 4 it is still the previous logical day.
    expect(getLogicalDate(new Date('2026-03-08T07:30:00Z'), 4, 'America/New_York')).toBe(
      '2026-03-07',
    );
    // 04:00 EDT = 08:00Z -> the new day starts.
    expect(getLogicalDate(new Date('2026-03-08T08:00:00Z'), 4, 'America/New_York')).toBe(
      '2026-03-08',
    );
  });
});

describe('logicalDayBounds', () => {
  it('spans exactly 24h in a zone without DST', () => {
    const { start, end } = logicalDayBounds('2026-11-07', 4, 'Europe/Moscow');
    expect(start.toISOString()).toBe('2026-11-07T01:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-08T01:00:00.000Z');
  });

  it('is consistent with getLogicalDate at both edges', () => {
    const tz = 'Europe/Berlin';
    const { start, end } = logicalDayBounds('2026-06-15', 4, tz);
    expect(getLogicalDate(start, 4, tz)).toBe('2026-06-15');
    expect(getLogicalDate(new Date(end.getTime() - 1), 4, tz)).toBe('2026-06-15');
    expect(getLogicalDate(end, 4, tz)).toBe('2026-06-16');
  });

  it('is 23h long on a spring-forward day (midnight start)', () => {
    const { start, end } = logicalDayBounds('2026-03-08', 0, 'America/New_York');
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(23);
  });

  it('is 25h long on a fall-back day (midnight start)', () => {
    const { start, end } = logicalDayBounds('2026-11-01', 0, 'America/New_York');
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(25);
  });

  it('rejects invalid input', () => {
    expect(() => logicalDayBounds('2026-02-30', 4, 'UTC')).toThrow(RangeError);
    expect(() => logicalDayBounds('2026-02-20', 30, 'UTC')).toThrow(RangeError);
  });
});

describe('FakeClock', () => {
  it('advances by days without mutating previous readings', () => {
    const clock = new FakeClock('2026-11-07T10:00:00Z');
    const before = clock.now();
    clock.advanceDays(3);
    expect(before.toISOString()).toBe('2026-11-07T10:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-11-10T10:00:00.000Z');
    clock.setTime('2027-01-01T00:00:00Z').advanceHours(2).advanceMinutes(30);
    expect(clock.now().toISOString()).toBe('2027-01-01T02:30:00.000Z');
  });
});

describe('addMonths', () => {
  it('adds and subtracts whole months', () => {
    expect(addMonths('2026-11-07', 1)).toBe('2026-12-07');
    expect(addMonths('2026-11-07', 3)).toBe('2027-02-07');
    expect(addMonths('2026-11-07', -11)).toBe('2025-12-07');
    expect(addMonths('2026-11-07', 0)).toBe('2026-11-07');
  });

  it('clamps to the end of a shorter month instead of spilling over', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('crosses year ends in both directions', () => {
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
  });
});

describe('makeLogicalDate', () => {
  it('builds real dates and rejects impossible ones', () => {
    expect(makeLogicalDate(2026, 11, 7)).toBe('2026-11-07');
    expect(makeLogicalDate(2028, 2, 29)).toBe('2028-02-29');
    expect(makeLogicalDate(2026, 2, 29)).toBeUndefined();
    expect(makeLogicalDate(2026, 13, 1)).toBeUndefined();
    expect(makeLogicalDate(2026, 4, 31)).toBeUndefined();
    expect(makeLogicalDate(26, 1, 1)).toBeUndefined();
  });
});
