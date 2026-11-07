/** The single local profile (docs/02-data-model.md "profile", docs/features/profile-and-onboarding.md). */
import { z } from 'zod';

export const MAX_SHOWCASE_ACHIEVEMENTS = 6;
export const MAX_GLOBAL_FREEZE_TOKENS = 3;
export const MAX_DISPLAY_NAME_LENGTH = 60;

export interface Profile {
  displayName: string;
  avatarPath: string | null;
  avatarFrameId: string | null;
  titleId: string | null;
  bio: string | null;
  showcaseAchievementIds: string[];
  freezeTokens: number;
  bestStreak: number;
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Fields that may be changed through `profileRepo.update`. */
export const profilePatchSchema = z
  .object({
    displayName: z.string().trim().max(MAX_DISPLAY_NAME_LENGTH),
    avatarPath: z.string().min(1).nullable(),
    avatarFrameId: z.string().min(1).nullable(),
    titleId: z.string().min(1).nullable(),
    bio: z.string().max(2000).nullable(),
    showcaseAchievementIds: z.array(z.string().min(1)).max(MAX_SHOWCASE_ACHIEVEMENTS),
    freezeTokens: z.number().int().min(0).max(MAX_GLOBAL_FREEZE_TOKENS),
    bestStreak: z.number().int().min(0),
    onboardingCompleted: z.boolean(),
  })
  .partial()
  .strict();

export type ProfilePatch = z.infer<typeof profilePatchSchema>;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The first user-perceived character (keeps emoji sequences and combining marks intact). */
function firstGrapheme(text: string): string {
  const first = graphemes.segment(text)[Symbol.iterator]().next();
  return first.done ? '' : first.value.segment;
}

/** Up to two initials for the fallback avatar ("Анна Петрова" → "АП", "bob" → "B"). */
export function profileInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/u).filter(Boolean);
  return words.slice(0, 2).map(firstGrapheme).join('').toLocaleUpperCase();
}

/** A stable hue (0–359) derived from a string, to seed the generated avatar gradient. */
export function hueFromString(value: string): number {
  let hash = 0;
  for (const char of value) {
    hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) | 0;
  }
  return Math.abs(hash) % 360;
}
