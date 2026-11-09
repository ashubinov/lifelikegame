import { describe, expect, it } from 'vitest';
import {
  defaultRule,
  hasEnded,
  isOccurrence,
  nextAfterCompletion,
  occurrencesBetween,
  parseRecurrence,
  planMaterialization,
  recurrenceSchema,
  serializeRecurrence,
  type Recurrence,
  type RecurrenceInput,
} from './recurrence';

const rule = (input: RecurrenceInput): Recurrence => recurrenceSchema.parse(input);

describe('recurrenceSchema', () => {
  it('fills in the interval and the mode', () => {
    expect(rule({ freq: 'daily' })).toMatchObject({ freq: 'daily', interval: 1, mode: 'fixed' });
  });

  it('sorts and de-duplicates weekday and month-day lists', () => {
    const parsed = rule({ freq: 'weekly', byWeekday: [5, 1, 5, 3], byMonthDay: [15, 1, 15] });
    expect(parsed.byWeekday).toEqual([1, 3, 5]);
    expect(parsed.byMonthDay).toEqual([1, 15]);
  });

  it('rejects impossible values', () => {
    expect(recurrenceSchema.safeParse({ freq: 'hourly' }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'daily', interval: 0 }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'weekly', byWeekday: [8] }).success).toBe(false);
    expect(recurrenceSchema.safeParse({ freq: 'daily', until: '2026-02-30' }).success).toBe(false);
  });

  it('round-trips through JSON and tolerates garbage', () => {
    const original = rule({ freq: 'monthly', interval: 2, byMonthDay: [1], count: 6 });
    expect(parseRecurrence(serializeRecurrence(original))).toEqual(original);
    expect(parseRecurrence(null)).toBeNull();
    expect(parseRecurrence('')).toBeNull();
    expect(parseRecurrence('{nope')).toBeNull();
    expect(parseRecurrence('{"freq":"sometimes"}')).toBeNull();
  });
});

describe('daily rules', () => {
  it('lists every day, every N days, from the anchor', () => {
    expect(
      occurrencesBetween(rule({ freq: 'daily' }), '2026-11-01', '2026-11-03', '2026-11-05'),
    ).toEqual(['2026-11-03', '2026-11-04', '2026-11-05']);
    expect(
      occurrencesBetween(
        rule({ freq: 'daily', interval: 3 }),
        '2026-11-01',
        '2026-11-01',
        '2026-11-12',
      ),
    ).toEqual(['2026-11-01', '2026-11-04', '2026-11-07', '2026-11-10']);
  });

  it('never goes before the anchor', () => {
    expect(
      occurrencesBetween(rule({ freq: 'daily' }), '2026-11-10', '2026-11-01', '2026-11-11'),
    ).toEqual(['2026-11-10', '2026-11-11']);
  });

  it('jumps close to a far-away window and still lands on the right days', () => {
    // 3-day rhythm starting 2020-01-01: 2026-11-07 is day 2502 (= 3 × 834), so it is on the beat.
    const found = occurrencesBetween(
      rule({ freq: 'daily', interval: 3 }),
      '2020-01-01',
      '2026-11-05',
      '2026-11-12',
    );
    expect(found).toEqual(['2026-11-07', '2026-11-10']);
  });
});

describe('weekly rules', () => {
  it('defaults to the weekday of the anchor', () => {
    // 2026-11-04 is a Wednesday.
    expect(
      occurrencesBetween(rule({ freq: 'weekly' }), '2026-11-04', '2026-11-01', '2026-11-30'),
    ).toEqual(['2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25']);
  });

  it('supports several weekdays and a two-week interval', () => {
    // Mon+Fri every second week, starting the week of 2026-11-02 (Monday).
    const found = occurrencesBetween(
      rule({ freq: 'weekly', interval: 2, byWeekday: [5, 1] }),
      '2026-11-02',
      '2026-11-01',
      '2026-12-06',
    );
    expect(found).toEqual([
      '2026-11-02',
      '2026-11-06',
      '2026-11-16',
      '2026-11-20',
      '2026-11-30',
      '2026-12-04',
    ]);
  });

  it('skips weekdays of the first week that lie before the anchor', () => {
    // Anchor on Wednesday: the Monday of that week is not an occurrence.
    const found = occurrencesBetween(
      rule({ freq: 'weekly', byWeekday: [1, 3] }),
      '2026-11-04',
      '2026-11-01',
      '2026-11-10',
    );
    expect(found).toEqual(['2026-11-04', '2026-11-09']);
  });

  it('honours a Sunday week start when pairing weekly intervals', () => {
    // Anchor Sunday 2026-11-08; weeks start on Sunday, so the 2-week step reaches 2026-11-22.
    const found = occurrencesBetween(
      rule({ freq: 'weekly', interval: 2, byWeekday: [7, 3] }),
      '2026-11-08',
      '2026-11-08',
      '2026-11-30',
      { weekStart: 'sunday' },
    );
    expect(found).toEqual(['2026-11-08', '2026-11-11', '2026-11-22', '2026-11-25']);
  });
});

describe('monthly rules', () => {
  it('repeats on the anchor day and clamps short months', () => {
    const found = occurrencesBetween(
      rule({ freq: 'monthly' }),
      '2026-01-31',
      '2026-01-01',
      '2026-05-31',
    );
    expect(found).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('supports several days of the month and an interval', () => {
    const found = occurrencesBetween(
      rule({ freq: 'monthly', interval: 2, byMonthDay: [1, 15] }),
      '2026-01-01',
      '2026-01-01',
      '2026-06-30',
    );
    expect(found).toEqual([
      '2026-01-01',
      '2026-01-15',
      '2026-03-01',
      '2026-03-15',
      '2026-05-01',
      '2026-05-15',
    ]);
  });

  it('does not list a clamped day twice (30 and 31 in a 30-day month)', () => {
    const found = occurrencesBetween(
      rule({ freq: 'monthly', byMonthDay: [30, 31] }),
      '2026-04-01',
      '2026-04-01',
      '2026-04-30',
    );
    expect(found).toEqual(['2026-04-30']);
  });

  it('jumps to a far window', () => {
    const found = occurrencesBetween(
      rule({ freq: 'monthly', byMonthDay: [10] }),
      '2020-01-10',
      '2026-10-01',
      '2026-12-31',
    );
    expect(found).toEqual(['2026-10-10', '2026-11-10', '2026-12-10']);
  });
});

describe('yearly rules', () => {
  it('repeats on the anchor date; Feb 29 falls back to Feb 28 in common years', () => {
    const found = occurrencesBetween(
      rule({ freq: 'yearly' }),
      '2024-02-29',
      '2024-01-01',
      '2029-12-31',
    );
    expect(found).toEqual([
      '2024-02-29',
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
      '2029-02-28',
    ]);
  });

  it('supports an interval and jumps to a far window', () => {
    expect(
      occurrencesBetween(
        rule({ freq: 'yearly', interval: 2 }),
        '2000-05-05',
        '2026-01-01',
        '2030-12-31',
      ),
    ).toEqual(['2026-05-05', '2028-05-05', '2030-05-05']);
  });
});

describe('until and count', () => {
  it('stops at `until` inclusive', () => {
    const found = occurrencesBetween(
      rule({ freq: 'daily', until: '2026-11-03' }),
      '2026-11-01',
      '2026-11-01',
      '2026-11-30',
    );
    expect(found).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
  });

  it('counts occurrences from the anchor, not from the window', () => {
    const found = occurrencesBetween(
      rule({ freq: 'daily', count: 3 }),
      '2026-11-01',
      '2026-11-02',
      '2026-11-30',
    );
    expect(found).toEqual(['2026-11-02', '2026-11-03']);
  });

  it('whichever ends first wins', () => {
    expect(
      occurrencesBetween(
        rule({ freq: 'daily', count: 10, until: '2026-11-02' }),
        '2026-11-01',
        '2026-11-01',
        '2026-11-30',
      ),
    ).toHaveLength(2);
  });

  it('an empty or reversed window gives nothing', () => {
    expect(
      occurrencesBetween(rule({ freq: 'daily' }), '2026-11-01', '2026-11-05', '2026-11-04'),
    ).toEqual([]);
  });

  it('knows whether a series has ended', () => {
    expect(hasEnded(rule({ freq: 'daily' }), '2026-01-01', '2026-11-07')).toBe(false);
    expect(hasEnded(rule({ freq: 'daily', until: '2026-11-01' }), '2026-01-01', '2026-11-07')).toBe(
      true,
    );
    expect(hasEnded(rule({ freq: 'daily', count: 5 }), '2026-01-01', '2026-11-07')).toBe(true);
    expect(hasEnded(rule({ freq: 'daily', count: 5 }), '2026-11-05', '2026-11-07')).toBe(false);
  });
});

describe('isOccurrence', () => {
  it('checks a single date', () => {
    const weekly = rule({ freq: 'weekly', byWeekday: [1, 3] });
    expect(isOccurrence(weekly, '2026-11-02', '2026-11-04')).toBe(true);
    expect(isOccurrence(weekly, '2026-11-02', '2026-11-05')).toBe(false);
  });
});

describe('after_completion', () => {
  it('adds the interval to the day the task was finished', () => {
    expect(
      nextAfterCompletion(
        rule({ freq: 'daily', interval: 3, mode: 'after_completion' }),
        '2026-11-07',
      ),
    ).toBe('2026-11-10');
    expect(
      nextAfterCompletion(
        rule({ freq: 'weekly', interval: 2, mode: 'after_completion' }),
        '2026-11-07',
      ),
    ).toBe('2026-11-21');
    expect(
      nextAfterCompletion(rule({ freq: 'monthly', mode: 'after_completion' }), '2026-01-31'),
    ).toBe('2026-02-28');
    expect(
      nextAfterCompletion(rule({ freq: 'yearly', mode: 'after_completion' }), '2024-02-29'),
    ).toBe('2025-02-28');
  });

  it('ends the series past `until`', () => {
    const limited = rule({ freq: 'daily', mode: 'after_completion', until: '2026-11-08' });
    expect(nextAfterCompletion(limited, '2026-11-07')).toBe('2026-11-08');
    expect(nextAfterCompletion(limited, '2026-11-08')).toBeNull();
  });
});

describe('planMaterialization', () => {
  const base = defaultRule('daily', '2026-11-07'); // generatedThrough = anchor

  it('creates the next 30 days after the first instance', () => {
    const plan = planMaterialization({ rule: base, anchor: '2026-11-07', today: '2026-11-07' });
    expect(plan.dates[0]).toBe('2026-11-08');
    expect(plan.dates).toHaveLength(30);
    expect(plan.dates.at(-1)).toBe('2026-12-07');
    expect(plan.through).toBe('2026-12-07');
  });

  it('only fills what is missing when run again later', () => {
    const first = planMaterialization({ rule: base, anchor: '2026-11-07', today: '2026-11-07' });
    const advanced = { ...base, generatedThrough: first.through };
    const again = planMaterialization({
      rule: advanced,
      anchor: '2026-11-07',
      today: '2026-11-07',
    });
    expect(again.dates).toEqual([]);
    const later = planMaterialization({
      rule: advanced,
      anchor: '2026-11-07',
      today: '2026-11-10',
    });
    expect(later.dates).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
    expect(later.through).toBe('2026-12-10');
  });

  it('never creates retroactive occurrences after a long absence', () => {
    const plan = planMaterialization({
      rule: { ...base, generatedThrough: '2026-11-10' },
      anchor: '2026-11-07',
      today: '2026-12-20',
    });
    expect(plan.dates[0]).toBe('2026-12-20');
    expect(plan.dates).toHaveLength(31);
  });

  it('respects count and until', () => {
    const counted = { ...base, count: 3 };
    expect(
      planMaterialization({ rule: counted, anchor: '2026-11-07', today: '2026-11-07' }).dates,
    ).toEqual(['2026-11-08', '2026-11-09']);
    const limited = { ...base, until: '2026-11-09' };
    expect(
      planMaterialization({ rule: limited, anchor: '2026-11-07', today: '2026-11-07' }).dates,
    ).toEqual(['2026-11-08', '2026-11-09']);
  });

  it('does nothing for after_completion series', () => {
    const plan = planMaterialization({
      rule: { ...base, mode: 'after_completion' },
      anchor: '2026-11-07',
      today: '2026-11-07',
    });
    expect(plan.dates).toEqual([]);
  });

  it('weekly series produce only their weekdays', () => {
    const weekly = defaultRule('weekly', '2026-11-04'); // Wednesday
    const plan = planMaterialization({ rule: weekly, anchor: '2026-11-04', today: '2026-11-04' });
    expect(plan.dates).toEqual(['2026-11-11', '2026-11-18', '2026-11-25', '2026-12-02']);
  });
});

describe('defaultRule', () => {
  it('anchors weekly and monthly rules on the date', () => {
    expect(defaultRule('weekly', '2026-11-04').byWeekday).toEqual([3]);
    expect(defaultRule('monthly', '2026-11-17').byMonthDay).toEqual([17]);
    expect(defaultRule('daily', '2026-11-17').generatedThrough).toBe('2026-11-17');
  });
});
