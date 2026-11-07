import { z } from 'zod';
import { MAX_SHOWCASE_ACHIEVEMENTS, type Profile } from '@/domain/profile';
import { bool01, jsonColumn } from './common';

export const profileRowSchema = z.object({
  id: z.literal('me'),
  display_name: z.string(),
  avatar_path: z.string().nullable(),
  avatar_frame_id: z.string().nullable(),
  title_id: z.string().nullable(),
  bio: z.string().nullable(),
  showcase_achievement_ids: jsonColumn(z.array(z.string()).max(MAX_SHOWCASE_ACHIEVEMENTS)),
  freeze_tokens: z.number().int(),
  best_streak: z.number().int(),
  onboarding_completed: bool01,
  created_at: z.string(),
  updated_at: z.string(),
});

export type ProfileRow = z.infer<typeof profileRowSchema>;

export function mapProfileRow(row: ProfileRow): Profile {
  return {
    displayName: row.display_name,
    avatarPath: row.avatar_path,
    avatarFrameId: row.avatar_frame_id,
    titleId: row.title_id,
    bio: row.bio,
    showcaseAchievementIds: row.showcase_achievement_ids,
    freezeTokens: row.freeze_tokens,
    bestStreak: row.best_streak,
    onboardingCompleted: row.onboarding_completed,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
