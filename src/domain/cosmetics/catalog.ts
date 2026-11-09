/**
 * The cosmetics catalogue (docs/04-gamification.md §6, docs/03-design-system.md §11).
 *
 * This is the single source of truth for what exists and how it unlocks. Migration `0004`
 * seeds the same rows into the `cosmetics` table (a test keeps them identical); the table adds
 * only the runtime state, `unlocked_at`.
 */
import { z } from 'zod';

export const COSMETIC_TYPES = ['frame', 'title', 'theme', 'background', 'accent'] as const;
export type CosmeticType = (typeof COSMETIC_TYPES)[number];

export const unlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('default') }),
  z.object({ type: z.literal('level'), gte: z.number().int().min(1) }),
  z.object({ type: z.literal('achievement'), id: z.string().min(1) }),
]);
export type CosmeticUnlock = z.infer<typeof unlockSchema>;

export interface CosmeticDef {
  /** Equal to `key`. */
  id: string;
  type: CosmeticType;
  key: string;
  /** i18n key in the `profile` namespace. */
  name: string;
  /** Rendering parameters; see each type's consumer. */
  asset: Record<string, unknown>;
  unlock: CosmeticUnlock;
}

const level = (gte: number): CosmeticUnlock => ({ type: 'level', gte });
const byAchievement = (key: string): CosmeticUnlock => ({
  type: 'achievement',
  id: achievementIdOf(key),
});

/** Built-in achievements have deterministic ids, so cosmetics can point at them. */
export function achievementIdOf(key: string): string {
  return `ach_${key}`;
}

function def(
  type: CosmeticType,
  key: string,
  unlock: CosmeticUnlock,
  asset: Record<string, unknown> = {},
): CosmeticDef {
  return { id: key, type, key, name: `cosmetic.${key}`, asset, unlock };
}

export const COSMETICS: readonly CosmeticDef[] = [
  // Frames
  def('frame', 'frame.thin', level(1)),
  def('frame', 'frame.double', level(5)),
  def('frame', 'frame.orbit_dashed', level(10)),
  def('frame', 'frame.gradient', level(20)),
  def('frame', 'frame.orbit_dot', level(30)),
  def('frame', 'frame.aurora', level(50)),
  def('frame', 'frame.rare', byAchievement('streak_30'), { rarity: 'rare' }),
  def('frame', 'frame.legendary', byAchievement('goal_epic'), { rarity: 'legendary' }),

  // Titles
  def('title', 'title.novice', level(1)),
  def('title', 'title.apprentice', level(5)),
  def('title', 'title.adept', level(10)),
  def('title', 'title.specialist', level(15)),
  def('title', 'title.expert', level(20)),
  def('title', 'title.master', level(30)),
  def('title', 'title.grandmaster', level(40)),
  def('title', 'title.legend', level(50)),
  def('title', 'title.unstoppable', byAchievement('streak_100')),
  def('title', 'title.polymath', byAchievement('tree_complete')),

  // Themes: the light themes and the accessibility theme are never locked.
  def('theme', 'theme.graphite', { type: 'default' }, { themeId: 'graphite' }),
  def('theme', 'theme.paper', { type: 'default' }, { themeId: 'paper' }),
  def('theme', 'theme.daylight', { type: 'default' }, { themeId: 'daylight' }),
  def('theme', 'theme.high-contrast', { type: 'default' }, { themeId: 'high-contrast' }),
  def('theme', 'theme.midnight', level(3), { themeId: 'midnight' }),
  def('theme', 'theme.ember', level(8), { themeId: 'ember' }),
  def('theme', 'theme.forest', level(12), { themeId: 'forest' }),
  def('theme', 'theme.mono', level(25), { themeId: 'mono' }),

  // Backgrounds (their value is an `appearance.background` setting)
  def('background', 'bg.solid', { type: 'default' }, { background: { type: 'solid' } }),
  def('background', 'bg.dusk', level(3), {
    background: {
      type: 'gradient',
      stops: [
        { color: '#1b1d3a', position: 0 },
        { color: '#3a2a52', position: 1 },
      ],
      angle: 160,
      animated: false,
    },
  }),
  def('background', 'bg.aurora', level(12), {
    background: { type: 'mesh', colors: ['#2b3a67', '#3d6b6b', '#5b3f7a'], speed: 0.3 },
  }),
  def('background', 'bg.stars', level(25), {
    background: { type: 'particles', density: 0.3, speed: 0.2 },
  }),
];

export function cosmeticById(id: string): CosmeticDef | undefined {
  return COSMETICS.find((cosmetic) => cosmetic.id === id);
}

export function cosmeticsOfType(type: CosmeticType): CosmeticDef[] {
  return COSMETICS.filter((cosmetic) => cosmetic.type === type);
}

/** Cosmetics a level-up from `from` to `to` unlocks (levels `from+1 … to`). */
export function cosmeticsUnlockedByLevels(from: number, to: number): CosmeticDef[] {
  return COSMETICS.filter(
    (c) => c.unlock.type === 'level' && c.unlock.gte > from && c.unlock.gte <= to,
  );
}

/** Cosmetics that unlock at `level` or lower. */
export function cosmeticsAtLevel(level: number): CosmeticDef[] {
  return COSMETICS.filter((c) => c.unlock.type === 'level' && c.unlock.gte <= level);
}

/** The next level that unlocks something, with what it unlocks. */
export function nextLevelUnlock(level: number): { level: number; cosmetics: CosmeticDef[] } | null {
  let next: number | null = null;
  for (const c of COSMETICS) {
    if (c.unlock.type === 'level' && c.unlock.gte > level) {
      next = next === null ? c.unlock.gte : Math.min(next, c.unlock.gte);
    }
  }
  if (next === null) return null;
  return {
    level: next,
    cosmetics: COSMETICS.filter((c) => c.unlock.type === 'level' && c.unlock.gte === next),
  };
}

export interface CosmeticState {
  unlocked: boolean;
  /** Why it is open (`default`, `level`, `achievement`, `setting`). */
  via: 'default' | 'level' | 'achievement' | 'setting' | 'locked';
}

/** Is a cosmetic usable? `unlockedAt` is the table state; `unlockAll` is the user's setting. */
export function cosmeticState(
  unlock: CosmeticUnlock,
  unlockedAt: string | null,
  unlockAll: boolean,
): CosmeticState {
  if (unlock.type === 'default') return { unlocked: true, via: 'default' };
  if (unlockedAt !== null) return { unlocked: true, via: unlock.type };
  if (unlockAll) return { unlocked: true, via: 'setting' };
  return { unlocked: false, via: 'locked' };
}

/** `appearance.background` setting shape stored in `asset.background`. */
export function backgroundOf(def: CosmeticDef): Record<string, unknown> | null {
  const value = def.asset.background;
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** A catalogue row with its runtime state, as the `cosmetics` table holds it. */
export interface CosmeticRow {
  id: string;
  type: CosmeticType;
  key: string;
  name: string;
  asset: Record<string, unknown>;
  unlock: CosmeticUnlock;
  unlockedAt: string | null;
}
