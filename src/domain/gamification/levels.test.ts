import { describe, expect, it } from 'vitest';
import {
  detectLevelUp,
  getLevelInfo,
  levelFromTotalXp,
  MAX_TABULATED_LEVEL,
  totalXpForLevel,
  xpToNext,
} from './levels';

describe('xpToNext (docs/04-gamification.md §2)', () => {
  it('matches the documented examples', () => {
    expect(xpToNext(1)).toBe(100);
    expect(xpToNext(2)).toBe(255);
    expect(xpToNext(5)).toBe(880);
    expect(xpToNext(10)).toBe(2240);
    expect(xpToNext(20)).toBe(5705);
  });

  it('always returns multiples of 5 and grows monotonically', () => {
    let previous = 0;
    for (let level = 1; level <= 60; level += 1) {
      const needed = xpToNext(level);
      expect(needed % 5).toBe(0);
      expect(needed).toBeGreaterThan(previous);
      previous = needed;
    }
  });

  it('rejects levels below 1 and fractions', () => {
    expect(() => xpToNext(0)).toThrow(RangeError);
    expect(() => xpToNext(1.5)).toThrow(RangeError);
  });

  it('honours a custom curve', () => {
    expect(xpToNext(1, { base: 200, exponent: 1 })).toBe(200);
    expect(xpToNext(4, { base: 100, exponent: 2 })).toBe(1600);
  });
});

describe('levelFromTotalXp', () => {
  it('starts at level 1', () => {
    expect(levelFromTotalXp(0)).toBe(1);
    expect(levelFromTotalXp(-50)).toBe(1);
  });

  it('handles exact boundaries', () => {
    expect(levelFromTotalXp(99)).toBe(1);
    expect(levelFromTotalXp(100)).toBe(2);
    expect(levelFromTotalXp(354)).toBe(2);
    expect(levelFromTotalXp(355)).toBe(3);
  });

  it('is the inverse of totalXpForLevel across the table', () => {
    for (let level = 1; level <= 80; level += 1) {
      const start = totalXpForLevel(level);
      expect(levelFromTotalXp(start)).toBe(level);
      if (level > 1) expect(levelFromTotalXp(start - 1)).toBe(level - 1);
    }
  });

  it('keeps working beyond the memoised range', () => {
    const level = MAX_TABULATED_LEVEL + 5;
    const start = totalXpForLevel(level);
    expect(levelFromTotalXp(start)).toBe(level);
    expect(levelFromTotalXp(start - 1)).toBe(level - 1);
  });
});

describe('getLevelInfo', () => {
  it('reports progress inside the level', () => {
    const info = getLevelInfo(150);
    expect(info.level).toBe(2);
    expect(info.xpIntoLevel).toBe(50);
    expect(info.xpForNext).toBe(255);
    expect(info.progress01).toBeCloseTo(50 / 255);
  });

  it('is at 0% exactly on a boundary', () => {
    const info = getLevelInfo(100);
    expect(info).toMatchObject({ level: 2, xpIntoLevel: 0, progress01: 0 });
  });

  it('never de-levels by default: the highest level reached is the floor', () => {
    const info = getLevelInfo(50, { highestLevelEver: 3 });
    expect(info.level).toBe(3);
    expect(info.xpIntoLevel).toBe(0); // max(0, …) progress inside the kept level
    expect(info.progress01).toBe(0);
  });

  it('derives the level purely from total XP when de-levelling is allowed', () => {
    expect(getLevelInfo(50, { highestLevelEver: 3, allowDelevel: true }).level).toBe(1);
  });

  it('clamps negative totals to an empty bar', () => {
    expect(getLevelInfo(-10)).toMatchObject({ level: 1, xpIntoLevel: 0, progress01: 0 });
  });
});

describe('detectLevelUp', () => {
  it('returns null when the level does not change', () => {
    expect(detectLevelUp(10, 90)).toBeNull();
  });

  it('detects a single level-up', () => {
    expect(detectLevelUp(90, 110)).toEqual({ from: 1, to: 2, levels: [2] });
  });

  it('lists every level crossed by a big jump', () => {
    expect(detectLevelUp(0, 800)).toEqual({ from: 1, to: 4, levels: [2, 3, 4] });
  });

  it('does not re-announce a level that was already reached', () => {
    // XP dropped after an undo, then climbed back: the displayed level never fell.
    expect(detectLevelUp(60, 120, { highestLevelEver: 3 })).toBeNull();
  });

  it('never fires for a decrease', () => {
    expect(detectLevelUp(500, 50)).toBeNull();
  });
});
