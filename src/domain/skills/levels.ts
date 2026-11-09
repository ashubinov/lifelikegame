/**
 * Skill levels (docs/04-gamification.md §3): a skill starts at level 0 and needs
 * `roundTo5(base × growth^k)` XP to go from level `k` to `k + 1`
 * (50, 65, 85, … with the defaults). Total XP is derived from the ledger, never stored.
 */

export interface SkillCurve {
  base: number;
  growth: number;
}

export const DEFAULT_SKILL_CURVE: SkillCurve = { base: 50, growth: 1.3 };

function roundTo5(value: number): number {
  return Math.round(value / 5) * 5;
}

/** XP needed to go from skill level `level` to `level + 1`. */
export function skillXpToNext(level: number, curve: SkillCurve = DEFAULT_SKILL_CURVE): number {
  return Math.max(5, roundTo5(curve.base * Math.pow(curve.growth, Math.max(0, level))));
}

/** Total XP at which a skill reaches `level` (level 0 → 0). */
export function skillXpForLevel(level: number, curve: SkillCurve = DEFAULT_SKILL_CURVE): number {
  let total = 0;
  for (let k = 0; k < level; k += 1) total += skillXpToNext(k, curve);
  return total;
}

export interface SkillLevelInfo {
  level: number;
  /** XP earned inside the current level (0 once mastered). */
  xpIntoLevel: number;
  /** XP the current level needs to be completed (0 once mastered). */
  xpForNext: number;
  /** XP still missing for the next level (0 once mastered). */
  xpRemaining: number;
  /** 0..1 inside the current level; 1 once mastered. */
  progress01: number;
  mastered: boolean;
  /** XP beyond what mastery needed ("+N overflow"). */
  overflow: number;
}

/**
 * Walks the curve for `totalXp`. Negative totals count as 0. At `maxLevel` the skill is mastered
 * and any further XP is reported as overflow.
 */
export function skillLevelInfo(
  totalXp: number,
  maxLevel: number,
  curve: SkillCurve = DEFAULT_SKILL_CURVE,
): SkillLevelInfo {
  let remaining = Math.max(0, Math.floor(totalXp));
  let level = 0;
  while (level < maxLevel) {
    const need = skillXpToNext(level, curve);
    if (remaining < need) {
      return {
        level,
        xpIntoLevel: remaining,
        xpForNext: need,
        xpRemaining: need - remaining,
        progress01: remaining / need,
        mastered: false,
        overflow: 0,
      };
    }
    remaining -= need;
    level += 1;
  }
  return {
    level: maxLevel,
    xpIntoLevel: 0,
    xpForNext: 0,
    xpRemaining: 0,
    progress01: 1,
    mastered: true,
    overflow: remaining,
  };
}

/** `skillLevelFromXp` from docs/features/skill-tree.md. */
export function skillLevelFromXp(
  totalXp: number,
  maxLevel: number,
  curve: SkillCurve = DEFAULT_SKILL_CURVE,
): number {
  return skillLevelInfo(totalXp, maxLevel, curve).level;
}
