import { describe, expect, it } from 'vitest';
import { resources } from '@/i18n/resources';
import { COSMETICS, achievementIdOf } from '../cosmetics/catalog';
import { BUILTIN_ACHIEVEMENTS, builtinByKey } from './builtin';
import { criteriaSchema, type Criteria } from './dsl';
import {
  collectRequirements,
  evaluate,
  requirementKey,
  type Measured,
  type Measurements,
} from './evaluate';

describe('built-in achievements', () => {
  it('has about forty, with unique keys', () => {
    expect(BUILTIN_ACHIEVEMENTS.length).toBeGreaterThanOrEqual(40);
    const keys = BUILTIN_ACHIEVEMENTS.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('includes every example from the spec', () => {
    const required = [
      'first_task',
      'tasks_10',
      'tasks_100',
      'tasks_500',
      'tasks_1000',
      'hard_worker',
      'on_time_50',
      'perfect_day',
      'perfect_week',
      'streak_7',
      'streak_30',
      'streak_100',
      'streak_365',
      'habit_first',
      'habit_master',
      'early_bird',
      'night_owl',
      'first_goal',
      'goal_epic',
      'level_5',
      'level_10',
      'level_25',
      'level_50',
      'first_skill_level',
      'skill_master',
      'tree_complete',
      'writer_10',
      'writer_10k_words',
      'deep_focus',
      'reflective',
      'ai_partner',
      'comeback',
    ];
    for (const key of required) expect(builtinByKey(key), key).toBeDefined();
  });

  it('every criteria is valid DSL', () => {
    for (const item of BUILTIN_ACHIEVEMENTS) {
      expect(criteriaSchema.safeParse(item.criteria).success, item.key).toBe(true);
    }
  });

  it('is localized in Russian and English', () => {
    for (const language of ['ru', 'en'] as const) {
      const ach = resources[language].achievements.ach as Record<
        string,
        { title: string; description: string }
      >;
      for (const item of BUILTIN_ACHIEVEMENTS) {
        expect(ach[item.key]?.title.trim(), `${language}:${item.key}`).toBeTruthy();
        expect(ach[item.key]?.description.trim(), `${language}:${item.key}`).toBeTruthy();
      }
      expect(Object.keys(ach).sort()).toEqual(BUILTIN_ACHIEVEMENTS.map((a) => a.key).sort());
    }
  });

  it('the spec names early_bird, night_owl and comeback as hidden', () => {
    const hidden = BUILTIN_ACHIEVEMENTS.filter((a) => a.hidden)
      .map((a) => a.key)
      .sort();
    expect(hidden).toEqual(['comeback', 'early_bird', 'night_owl']);
  });

  it('rarities follow the spec table', () => {
    const rarity = (key: string): string | undefined => builtinByKey(key)?.rarity;
    expect(rarity('tasks_10')).toBe('common');
    expect(rarity('tasks_100')).toBe('uncommon');
    expect(rarity('tasks_500')).toBe('rare');
    expect(rarity('tasks_1000')).toBe('epic');
    expect(rarity('streak_365')).toBe('legendary');
    expect(rarity('goal_epic')).toBe('legendary');
    expect(rarity('level_25')).toBe('epic');
    expect(rarity('comeback')).toBe('rare');
  });

  it('reward cosmetics exist and point back at their achievement', () => {
    for (const item of BUILTIN_ACHIEVEMENTS) {
      if (!item.rewardCosmetic) continue;
      const cosmetic = COSMETICS.find((c) => c.id === item.rewardCosmetic);
      expect(cosmetic, item.key).toBeDefined();
      expect(cosmetic?.unlock).toEqual({ type: 'achievement', id: achievementIdOf(item.key) });
    }
  });

  /**
   * Each built-in is met exactly at its threshold and not one step below it, using synthetic
   * measurements (the DB-backed engine is covered by tests/achievements.engine.test.ts).
   */
  describe('unlock thresholds', () => {
    /** Measurements that satisfy every leaf of `criteria` exactly, minus `shortBy`. */
    function measurements(criteria: Criteria, shortBy: number): Measurements {
      const map = new Map<string, Measured>();
      const visit = (node: Criteria): void => {
        if (node.type === 'all' || node.type === 'any') {
          node.of.forEach(visit);
          return;
        }
        if (node.type === 'manual') return;
        for (const requirement of collectRequirements(node)) {
          let target = 1;
          if ('gte' in node) target = node.gte;
          map.set(requirementKey(requirement), {
            current: Math.max(0, target - shortBy),
            target,
          });
        }
      };
      visit(criteria);
      return map;
    }

    it.each(BUILTIN_ACHIEVEMENTS.map((a) => [a.key, a.criteria] as const))(
      '%s',
      (_key, criteria) => {
        expect(evaluate(criteria, measurements(criteria, 0)).met).toBe(true);
        expect(evaluate(criteria, measurements(criteria, 1)).met).toBe(false);
      },
    );
  });
});
