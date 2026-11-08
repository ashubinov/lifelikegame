import { describe, expect, it } from 'vitest';
import {
  antiFarmMultiplier,
  computeTaskXp,
  DEFAULT_XP_RULES,
  splitSkillShares,
  streakMultiplier,
  type TaskXpInput,
} from './xp';

const input = (overrides: Partial<TaskXpInput> = {}): TaskXpInput => ({
  difficulty: 'medium',
  completedDate: '2026-11-07',
  streakDays: 0,
  sameDifficultyDoneToday: 0,
  ...overrides,
});

describe('base XP by difficulty (§1.1)', () => {
  it.each([
    ['trivial', 5],
    ['easy', 10],
    ['medium', 20],
    ['hard', 40],
    ['epic', 80],
  ] as const)('%s → %i', (difficulty, expected) => {
    expect(computeTaskXp(input({ difficulty })).amount).toBe(expected);
  });

  it('xp_override replaces the base value', () => {
    const result = computeTaskXp(input({ difficulty: 'epic', xpOverride: 7 }));
    expect(result.amount).toBe(7);
    expect(result.overridden).toBe(true);
  });

  it('an override of 0 is respected (not treated as "unset")', () => {
    expect(computeTaskXp(input({ xpOverride: 0 })).amount).toBe(0);
  });

  it('uses custom base values from the rules', () => {
    const rules = {
      ...DEFAULT_XP_RULES,
      difficultyBase: { ...DEFAULT_XP_RULES.difficultyBase, medium: 30 },
    };
    expect(computeTaskXp(input(), rules).amount).toBe(30);
  });
});

describe('on-time bonus', () => {
  it('×1.10 when completed on the due date', () => {
    const result = computeTaskXp(input({ dueDate: '2026-11-07' }));
    expect(result.onTimeMultiplier).toBeCloseTo(1.1);
    expect(result.amount).toBe(22);
  });

  it('×1.10 when completed before the due date', () => {
    expect(computeTaskXp(input({ dueDate: '2026-11-20' })).amount).toBe(22);
  });

  it('no bonus when late or when there is no due date', () => {
    expect(computeTaskXp(input({ dueDate: '2026-11-06' })).amount).toBe(20);
    expect(computeTaskXp(input({ dueDate: null })).amount).toBe(20);
  });
});

describe('streak bonus', () => {
  it('×(1 + days × 0.005)', () => {
    expect(streakMultiplier(10)).toBeCloseTo(1.05);
    expect(computeTaskXp(input({ streakDays: 10, difficulty: 'epic' })).amount).toBe(84);
  });

  it('is capped at 30 days (+15%)', () => {
    expect(streakMultiplier(30)).toBeCloseTo(1.15);
    expect(streakMultiplier(300)).toBeCloseTo(1.15);
  });

  it('ignores negative streaks', () => {
    expect(streakMultiplier(-5)).toBe(1);
  });
});

describe('anti-farm diminishing returns', () => {
  it('the 10th trivial task is still full, the 11th gets half, the 21st a quarter', () => {
    expect(computeTaskXp(input({ difficulty: 'trivial', sameDifficultyDoneToday: 9 })).amount).toBe(
      5,
    );
    expect(
      computeTaskXp(input({ difficulty: 'trivial', sameDifficultyDoneToday: 10 })).amount,
    ).toBe(3); // 2.5 → 3
    expect(
      computeTaskXp(input({ difficulty: 'trivial', sameDifficultyDoneToday: 19 })).amount,
    ).toBe(3);
    expect(
      computeTaskXp(input({ difficulty: 'trivial', sameDifficultyDoneToday: 20 })).amount,
    ).toBe(1); // 1.25 → 1
  });

  it('applies to easy tasks too', () => {
    expect(antiFarmMultiplier('easy', 10)).toBe(0.5);
    expect(antiFarmMultiplier('easy', 20)).toBe(0.25);
  });

  it('never reduces medium and above', () => {
    for (const difficulty of ['medium', 'hard', 'epic'] as const) {
      expect(antiFarmMultiplier(difficulty, 50)).toBe(1);
    }
  });

  it('can be switched off', () => {
    const rules = { ...DEFAULT_XP_RULES, antiFarmEnabled: false };
    expect(
      computeTaskXp(input({ difficulty: 'trivial', sameDifficultyDoneToday: 30 }), rules).amount,
    ).toBe(5);
  });
});

describe('combining modifiers', () => {
  it('multiplies then rounds once at the end', () => {
    // 10 × 1.1 × 1.075 × 0.5 = 5.9125 → 6
    const result = computeTaskXp(
      input({
        difficulty: 'easy',
        dueDate: '2026-11-07',
        streakDays: 15,
        sameDifficultyDoneToday: 10,
      }),
    );
    expect(result.amount).toBe(6);
  });

  it('records every multiplier for the history view', () => {
    const result = computeTaskXp(input({ dueDate: '2026-11-07', streakDays: 4 }));
    expect(result).toMatchObject({
      base: 20,
      overridden: false,
      streakDays: 4,
      difficulty: 'medium',
      antiFarmMultiplier: 1,
    });
    expect(result.streakMultiplier).toBeCloseTo(1.02);
  });

  it('is deterministic: the same input always yields the same amount', () => {
    const args = input({ difficulty: 'hard', dueDate: '2026-11-09', streakDays: 12 });
    expect(computeTaskXp(args)).toEqual(computeTaskXp(args));
  });
});

describe('splitSkillShares (§1.2)', () => {
  it('splits proportionally to weight', () => {
    expect(
      splitSkillShares(20, [
        { skillId: 'a', weight: 3 },
        { skillId: 'b', weight: 1 },
      ]),
    ).toEqual([
      { skillId: 'a', amount: 15 },
      { skillId: 'b', amount: 5 },
    ]);
  });

  it('gives a lone skill the whole amount', () => {
    expect(splitSkillShares(8, [{ skillId: 'a', weight: 0.4 }])).toEqual([
      { skillId: 'a', amount: 8 },
    ]);
  });

  it('returns nothing for no skills or no XP', () => {
    expect(splitSkillShares(10, [])).toEqual([]);
    expect(splitSkillShares(0, [{ skillId: 'a', weight: 1 }])).toEqual([]);
  });
});
