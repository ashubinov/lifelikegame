/**
 * Maps the `xp.*` / `gamification.*` settings onto the pure domain rule objects.
 * Kept in one place so every caller reads the same keys.
 */
import type { LevelCurve } from '@/domain/gamification/levels';
import type { XpRules } from '@/domain/gamification/xp';
import type { SkillCurve } from '@/domain/skills/levels';
import type { Settings } from '@/domain/settings/schema';

export function xpRulesFromSettings(settings: Settings): XpRules {
  return {
    difficultyBase: settings['xp.difficulty_base'],
    onTimeBonus: settings['xp.on_time_bonus'],
    streakBonusPerDay: settings['xp.streak_bonus_per_day'],
    streakBonusCapDays: settings['xp.streak_bonus_cap_days'],
    antiFarmEnabled: settings['xp.anti_farm_enabled'],
  };
}

export function levelCurveFromSettings(settings: Settings): LevelCurve {
  return settings['xp.level_curve'];
}

export function skillCurveFromSettings(settings: Settings): SkillCurve {
  return settings['xp.skill_curve'];
}
