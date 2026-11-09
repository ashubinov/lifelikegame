import { describe, expect, it } from 'vitest';
import {
  COSMETICS,
  backgroundOf,
  cosmeticById,
  cosmeticState,
  cosmeticsAtLevel,
  cosmeticsOfType,
  cosmeticsUnlockedByLevels,
  nextLevelUnlock,
  unlockSchema,
} from './catalog';
import { backgroundSchema } from '../settings/schema';

describe('cosmetics catalogue', () => {
  it('has unique ids and keys, and every unlock parses', () => {
    expect(new Set(COSMETICS.map((c) => c.id)).size).toBe(COSMETICS.length);
    expect(new Set(COSMETICS.map((c) => c.key)).size).toBe(COSMETICS.length);
    for (const cosmetic of COSMETICS) {
      expect(unlockSchema.safeParse(cosmetic.unlock).success, cosmetic.id).toBe(true);
    }
  });

  it('follows the level table of docs/04-gamification.md §6', () => {
    const level = (id: string): number | undefined => {
      const unlock = cosmeticById(id)?.unlock;
      return unlock?.type === 'level' ? unlock.gte : undefined;
    };
    expect(level('title.novice')).toBe(1);
    expect(level('title.apprentice')).toBe(5);
    expect(level('title.adept')).toBe(10);
    expect(level('title.specialist')).toBe(15);
    expect(level('title.expert')).toBe(20);
    expect(level('title.master')).toBe(30);
    expect(level('title.grandmaster')).toBe(40);
    expect(level('title.legend')).toBe(50);
    expect(level('frame.thin')).toBe(1);
    expect(level('frame.double')).toBe(5);
    expect(level('frame.orbit_dashed')).toBe(10);
    expect(level('frame.gradient')).toBe(20);
    expect(level('frame.orbit_dot')).toBe(30);
    expect(level('frame.aurora')).toBe(50);
    // "Extra themes and backgrounds unlock at levels 3, 8, 12 and 25 (ember at 8, aurora at 12)."
    expect(level('theme.ember')).toBe(8);
    expect(level('bg.aurora')).toBe(12);
    const extraLevels = new Set(
      COSMETICS.filter((c) => c.type === 'theme' || c.type === 'background')
        .map((c) => (c.unlock.type === 'level' ? c.unlock.gte : 0))
        .filter((gte) => gte > 0),
    );
    expect([...extraLevels].sort((a, b) => a - b)).toEqual([3, 8, 12, 25]);
  });

  it('never locks the light themes or the accessibility theme', () => {
    for (const id of ['theme.graphite', 'theme.paper', 'theme.daylight', 'theme.high-contrast']) {
      expect(cosmeticById(id)?.unlock).toEqual({ type: 'default' });
    }
  });

  it('every background asset is a valid appearance.background value', () => {
    for (const cosmetic of cosmeticsOfType('background')) {
      const background = backgroundOf(cosmetic);
      expect(background, cosmetic.id).not.toBeNull();
      expect(backgroundSchema.safeParse(background).success, cosmetic.id).toBe(true);
    }
  });

  it('lists what a level-up unlocks, including jumps over several levels', () => {
    expect(
      cosmeticsUnlockedByLevels(4, 5)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['frame.double', 'title.apprentice']);
    expect(
      cosmeticsUnlockedByLevels(2, 3)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['bg.dusk', 'theme.midnight']);
    const jump = cosmeticsUnlockedByLevels(1, 10).map((c) => c.id);
    expect(jump).toContain('frame.orbit_dashed');
    expect(jump).toContain('title.apprentice');
    expect(jump).not.toContain('title.novice');
    expect(cosmeticsUnlockedByLevels(6, 7)).toEqual([]);
  });

  it('knows everything open at a level and the next reward', () => {
    expect(
      cosmeticsAtLevel(1)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['frame.thin', 'title.novice']);
    expect(nextLevelUnlock(1)?.level).toBe(3);
    expect(nextLevelUnlock(5)?.level).toBe(8);
    expect(nextLevelUnlock(50)).toBeNull();
  });

  it('cosmeticState: default and unlocked are open, the setting opens the rest', () => {
    expect(cosmeticState({ type: 'default' }, null, false)).toEqual({
      unlocked: true,
      via: 'default',
    });
    expect(cosmeticState({ type: 'level', gte: 5 }, '2026-11-01T00:00:00.000Z', false)).toEqual({
      unlocked: true,
      via: 'level',
    });
    expect(cosmeticState({ type: 'level', gte: 5 }, null, false).unlocked).toBe(false);
    expect(cosmeticState({ type: 'achievement', id: 'ach_x' }, null, true)).toEqual({
      unlocked: true,
      via: 'setting',
    });
  });
});
