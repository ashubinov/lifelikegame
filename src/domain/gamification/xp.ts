/**
 * XP for completing a task (docs/04-gamification.md §1.1).
 *
 * base × on-time bonus × streak bonus × anti-farm, rounded to an integer at the very end.
 * Skill shares (§1.2) are split from the resulting amount; they belong to M4 but the split
 * is pure and tiny, so it lives here with the rest of the formulas.
 */
import type { Difficulty } from '../tasks/types';

export interface XpRules {
  difficultyBase: Record<Difficulty, number>;
  /** `xp.on_time_bonus`: 0.1 means ×1.10. */
  onTimeBonus: number;
  /** `xp.streak_bonus_per_day`: 0.005 per streak day. */
  streakBonusPerDay: number;
  /** `xp.streak_bonus_cap_days`. */
  streakBonusCapDays: number;
  /** `xp.anti_farm_enabled`. */
  antiFarmEnabled: boolean;
}

export const DEFAULT_XP_RULES: XpRules = {
  difficultyBase: { trivial: 5, easy: 10, medium: 20, hard: 40, epic: 80 },
  onTimeBonus: 0.1,
  streakBonusPerDay: 0.005,
  streakBonusCapDays: 30,
  antiFarmEnabled: true,
};

export interface TaskXpInput {
  difficulty: Difficulty;
  /** `xp_override`: replaces the base value when set. */
  xpOverride?: number | null;
  /** The task's `due_date`, if any. */
  dueDate?: string | null;
  /** Logical date of the completion. */
  completedDate: string;
  /** Consecutive active days ending the day *before* `completedDate`. */
  streakDays: number;
  /** Same-difficulty tasks already completed on `completedDate` (this task not included). */
  sameDifficultyDoneToday: number;
}

/** What was applied, stored in `xp_events.meta` so history can explain every number. */
export interface TaskXpBreakdown {
  amount: number;
  base: number;
  overridden: boolean;
  onTimeMultiplier: number;
  streakMultiplier: number;
  antiFarmMultiplier: number;
  streakDays: number;
  difficulty: Difficulty;
}

/** Difficulties that are subject to diminishing returns. Medium and above never are. */
const FARMABLE: ReadonlySet<Difficulty> = new Set<Difficulty>(['trivial', 'easy']);

/**
 * Multiplier for the (n+1)-th same-difficulty completion of a day:
 * beyond the 10th → ×0.5, beyond the 20th → ×0.25.
 */
export function antiFarmMultiplier(
  difficulty: Difficulty,
  alreadyDoneToday: number,
  enabled = true,
): number {
  if (!enabled || !FARMABLE.has(difficulty)) return 1;
  const position = alreadyDoneToday + 1;
  if (position > 20) return 0.25;
  if (position > 10) return 0.5;
  return 1;
}

/** `×(1 + min(streakDays, cap) × perDay)`, e.g. at most +15% with the defaults. */
export function streakMultiplier(streakDays: number, rules: XpRules = DEFAULT_XP_RULES): number {
  const days = Math.min(Math.max(0, streakDays), rules.streakBonusCapDays);
  return 1 + days * rules.streakBonusPerDay;
}

export function computeTaskXp(
  input: TaskXpInput,
  rules: XpRules = DEFAULT_XP_RULES,
): TaskXpBreakdown {
  const overridden = input.xpOverride !== null && input.xpOverride !== undefined;
  const base = overridden ? (input.xpOverride ?? 0) : rules.difficultyBase[input.difficulty];

  const onTime =
    input.dueDate !== null && input.dueDate !== undefined && input.completedDate <= input.dueDate
      ? 1 + rules.onTimeBonus
      : 1;
  const streak = streakMultiplier(input.streakDays, rules);
  const farm = antiFarmMultiplier(
    input.difficulty,
    input.sameDifficultyDoneToday,
    rules.antiFarmEnabled,
  );

  return {
    amount: Math.max(0, Math.round(base * onTime * streak * farm)),
    base,
    overridden,
    onTimeMultiplier: onTime,
    streakMultiplier: streak,
    antiFarmMultiplier: farm,
    streakDays: input.streakDays,
    difficulty: input.difficulty,
  };
}

export interface SkillWeight {
  skillId: string;
  weight: number;
}

export interface SkillShare {
  skillId: string;
  amount: number;
}

/** Each skill gets `round(X × w / Σw)` in addition to (not out of) the profile XP (§1.2). */
export function splitSkillShares(amount: number, skills: readonly SkillWeight[]): SkillShare[] {
  const total = skills.reduce((sum, skill) => sum + skill.weight, 0);
  if (total <= 0 || amount <= 0) return [];
  return skills.map((skill) => ({
    skillId: skill.skillId,
    amount: Math.round((amount * skill.weight) / total),
  }));
}
