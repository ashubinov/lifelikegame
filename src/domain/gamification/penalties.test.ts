import { describe, expect, it } from 'vitest';
import { defaultSettings } from '@/domain/settings/schema';
import type { HabitCore, LogCore } from '@/domain/habits/types';
import {
  capToBalance,
  habitMissPenalty,
  missedHabitOccurrences,
  overduePenalty,
  overduePercent,
  penaltyRules,
  skillDecay,
  taskBaseXp,
} from './penalties';

const rule = { firstPct: 50, dailyPct: 10 };

describe('penaltyRules', () => {
  it('soft mode never penalises, hard turns everything on, custom follows the toggles', () => {
    const s = defaultSettings();
    expect(penaltyRules(s)).toEqual({ overdue: null, habitMiss: null, decay: null });
    const hard = penaltyRules({ ...s, 'gamification.penalty_mode': 'hard' });
    expect(hard.overdue).toEqual(rule);
    expect(hard.habitMiss).toEqual({ pct: 50 });
    expect(hard.decay).toEqual({ afterDays: 14, dailyPct: 2 });
    const custom = penaltyRules({
      ...s,
      'gamification.penalty_mode': 'custom',
      'penalty.habit_miss_enabled': true,
      'penalty.habit_miss_pct': 30,
    });
    expect(custom).toEqual({ overdue: null, habitMiss: { pct: 30 }, decay: null });
  });
});

describe('overdue penalty', () => {
  it('is 50 % on the first closed day after the deadline, then 10 % a day, capped at 100 %', () => {
    expect(overduePercent('2026-11-10', '2026-11-10', rule)).toBe(0);
    expect(overduePercent('2026-11-10', '2026-11-11', rule)).toBe(50);
    expect(overduePercent('2026-11-10', '2026-11-12', rule)).toBe(60);
    expect(overduePercent('2026-11-10', '2026-11-15', rule)).toBe(90);
    expect(overduePercent('2026-11-10', '2026-11-16', rule)).toBe(100);
    expect(overduePercent('2026-11-10', '2026-12-30', rule)).toBe(100);
  });

  it('only takes what was not taken yet, so the total never exceeds the base XP', () => {
    const input = { baseXp: 20, dueDate: '2026-11-10', rule };
    expect(overduePenalty({ ...input, closedDate: '2026-11-11', alreadyTaken: 0 })).toBe(10);
    expect(overduePenalty({ ...input, closedDate: '2026-11-12', alreadyTaken: 10 })).toBe(2);
    expect(overduePenalty({ ...input, closedDate: '2026-11-30', alreadyTaken: 20 })).toBe(0);
    // Catching up several days at once takes the whole difference in one go.
    expect(overduePenalty({ ...input, closedDate: '2026-11-13', alreadyTaken: 0 })).toBe(14);
  });

  it('uses the XP override as the base', () => {
    const bases = defaultSettings()['xp.difficulty_base'];
    expect(taskBaseXp({ difficulty: 'hard', xpOverride: null }, bases)).toBe(40);
    expect(taskBaseXp({ difficulty: 'hard', xpOverride: 7 }, bases)).toBe(7);
  });
});

describe('missed habits', () => {
  const daily: HabitCore = {
    schedule: { type: 'daily' },
    startDate: '2026-11-01',
    kind: 'boolean',
    targetValue: 1,
  };
  const logs = (entries: [string, LogCore][]) => new Map(entries);

  it('a scheduled day without a log is a miss; a frozen or skipped day is not', () => {
    expect(missedHabitOccurrences(daily, logs([]), '2026-11-05', 'monday', false)).toBe(1);
    const frozen = logs([['2026-11-05', { status: 'frozen', value: 0 }]]);
    expect(missedHabitOccurrences(daily, frozen, '2026-11-05', 'monday', false)).toBe(0);
    const skipped = logs([['2026-11-05', { status: 'skipped', value: 0 }]]);
    expect(missedHabitOccurrences(daily, skipped, '2026-11-05', 'monday', false)).toBe(0);
    expect(missedHabitOccurrences(daily, logs([]), '2026-10-30', 'monday', false)).toBe(0);
  });

  it('a weekday habit ignores days it is not due', () => {
    const weekdays: HabitCore = { ...daily, schedule: { type: 'weekdays', days: [1, 3, 5] } };
    // 2026-11-10 is a Tuesday, 2026-11-11 a Wednesday.
    expect(missedHabitOccurrences(weekdays, logs([]), '2026-11-10', 'monday', false)).toBe(0);
    expect(missedHabitOccurrences(weekdays, logs([]), '2026-11-11', 'monday', false)).toBe(1);
  });

  it('a times-per-week habit is judged on the last day of its week', () => {
    const weekly: HabitCore = { ...daily, schedule: { type: 'times_per_week', n: 3 } };
    const one = logs([['2026-11-10', { status: 'done', value: 1 }]]);
    expect(missedHabitOccurrences(weekly, one, '2026-11-14', 'monday', false)).toBe(0);
    expect(missedHabitOccurrences(weekly, one, '2026-11-15', 'monday', false)).toBe(2);
  });

  it('costs the configured share of the base XP per miss', () => {
    expect(habitMissPenalty(10, 50)).toBe(5);
    expect(habitMissPenalty(10, 50, 2)).toBe(10);
    expect(habitMissPenalty(10, 50, 0)).toBe(0);
  });
});

describe('skill decay', () => {
  const rule2 = { afterDays: 14, dailyPct: 2 };
  it('starts after the idle period and never drops below the start of the level', () => {
    const base = { closedDate: '2026-11-20', mastered: false, rule: rule2 };
    expect(skillDecay({ ...base, lastXpDate: '2026-11-10', xpIntoLevel: 100 })).toBe(0);
    expect(skillDecay({ ...base, lastXpDate: '2026-11-06', xpIntoLevel: 100 })).toBe(2);
    expect(skillDecay({ ...base, lastXpDate: '2026-11-06', xpIntoLevel: 0 })).toBe(0);
    expect(
      skillDecay({
        ...base,
        lastXpDate: '2026-11-06',
        xpIntoLevel: 3,
        rule: { ...rule2, dailyPct: 100 },
      }),
    ).toBe(3);
    expect(
      skillDecay({ ...base, lastXpDate: '2026-11-06', xpIntoLevel: 100, mastered: true }),
    ).toBe(0);
    expect(skillDecay({ ...base, lastXpDate: null, xpIntoLevel: 100 })).toBe(0);
  });
});

describe('capToBalance', () => {
  it('never takes the profile below zero', () => {
    expect(capToBalance(30, 100)).toBe(30);
    expect(capToBalance(30, 12)).toBe(12);
    expect(capToBalance(30, 0)).toBe(0);
    expect(capToBalance(30, -5)).toBe(0);
  });
});
