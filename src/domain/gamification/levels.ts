/**
 * Profile level curve (docs/04-gamification.md §2).
 *
 * `xpToNext(L) = roundTo5(base × L^exponent)`; level 1 is the starting level.
 * Everything here is a pure function of the curve parameters and a total XP number.
 */

export interface LevelCurve {
  base: number;
  exponent: number;
}

export const DEFAULT_LEVEL_CURVE: LevelCurve = { base: 100, exponent: 1.35 };

/** Thresholds are memoised up to this level; beyond it the walk continues lazily. */
export const MAX_TABULATED_LEVEL = 200;

export interface LevelInfo {
  /** Displayed level (≥ 1). */
  level: number;
  /** XP earned inside the current level. */
  xpIntoLevel: number;
  /** XP the current level needs in total to reach the next one. */
  xpForNext: number;
  /** `xpIntoLevel / xpForNext`, clamped to 0..1. */
  progress01: number;
}

function roundTo5(value: number): number {
  return Math.round(value / 5) * 5;
}

/** XP needed to go from level `level` to `level + 1`. */
export function xpToNext(level: number, curve: LevelCurve = DEFAULT_LEVEL_CURVE): number {
  if (!Number.isInteger(level) || level < 1) {
    throw new RangeError(`level must be an integer ≥ 1, got ${level}`);
  }
  // Never below 5 so a degenerate curve cannot create zero-width levels.
  return Math.max(5, roundTo5(curve.base * Math.pow(level, curve.exponent)));
}

const tables = new Map<string, number[]>();

/** `thresholds[L - 1]` = total XP at which level `L` starts (thresholds[0] = 0). */
function thresholdsFor(curve: LevelCurve): number[] {
  const key = `${curve.base}:${curve.exponent}`;
  let table = tables.get(key);
  if (!table) {
    table = [0];
    for (let level = 1; level < MAX_TABULATED_LEVEL; level += 1) {
      table.push((table[level - 1] ?? 0) + xpToNext(level, curve));
    }
    tables.set(key, table);
  }
  return table;
}

/** Total XP at which `level` starts (level 1 → 0). */
export function totalXpForLevel(level: number, curve: LevelCurve = DEFAULT_LEVEL_CURVE): number {
  if (!Number.isInteger(level) || level < 1) {
    throw new RangeError(`level must be an integer ≥ 1, got ${level}`);
  }
  const table = thresholdsFor(curve);
  if (level <= table.length) return table[level - 1] ?? 0;
  let total = table[table.length - 1] ?? 0;
  for (let l = table.length; l < level; l += 1) total += xpToNext(l, curve);
  return total;
}

/** The level a total XP corresponds to, ignoring any "never de-level" floor. */
export function levelFromTotalXp(total: number, curve: LevelCurve = DEFAULT_LEVEL_CURVE): number {
  const xp = Math.max(0, total);
  const table = thresholdsFor(curve);
  // Binary search for the last threshold ≤ xp.
  let lo = 0;
  let hi = table.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((table[mid] ?? 0) <= xp) lo = mid;
    else hi = mid - 1;
  }
  let level = lo + 1;
  if (level === table.length) {
    // Past the memoised range: keep walking.
    let start = table[lo] ?? 0;
    while (start + xpToNext(level, curve) <= xp) {
      start += xpToNext(level, curve);
      level += 1;
    }
  }
  return level;
}

export interface LevelOptions {
  curve?: LevelCurve;
  /** Highest level ever reached (from `level_history`); used while `allowDelevel` is off. */
  highestLevelEver?: number;
  /** `gamification.allow_delevel`. When true the level is purely derived from total XP. */
  allowDelevel?: boolean;
}

/**
 * The level shown in the UI.
 *
 * With `allowDelevel = false` (default) the displayed level is
 * `max(levelFromTotalXp(total), highestLevelEver)`, and the bar shows `max(0, …)` progress
 * inside that level (so a reverted task can never push the bar below empty).
 */
export function getLevelInfo(total: number, options: LevelOptions = {}): LevelInfo {
  const curve = options.curve ?? DEFAULT_LEVEL_CURVE;
  const derived = levelFromTotalXp(total, curve);
  const level = options.allowDelevel ? derived : Math.max(derived, options.highestLevelEver ?? 1);
  const start = totalXpForLevel(level, curve);
  const xpForNext = xpToNext(level, curve);
  const xpIntoLevel = Math.min(Math.max(0, Math.max(0, total) - start), xpForNext);
  return {
    level,
    xpIntoLevel,
    xpForNext,
    progress01: xpForNext === 0 ? 0 : xpIntoLevel / xpForNext,
  };
}

export interface LevelUp {
  from: number;
  to: number;
  /** Every level crossed, in order (`from + 1 … to`). */
  levels: number[];
}

/**
 * Detects a level-up between two totals. Returns `null` unless the displayed level grew.
 * `highestLevelEver` is the value *before* this change.
 */
export function detectLevelUp(
  totalBefore: number,
  totalAfter: number,
  options: LevelOptions = {},
): LevelUp | null {
  const before = getLevelInfo(totalBefore, options).level;
  const after = getLevelInfo(totalAfter, options).level;
  if (after <= before) return null;
  const levels: number[] = [];
  for (let level = before + 1; level <= after; level += 1) levels.push(level);
  return { from: before, to: after, levels };
}
