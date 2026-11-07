import type { Profile, ProfilePatch } from '@/domain/profile';
import { profilePatchSchema } from '@/domain/profile';
import type { Clock } from '@/domain/time';
import type { DbClient, SqlParam } from '../client';
import { mapProfileRow, profileRowSchema } from '../schemas/profile';

const COLUMN_BY_FIELD = {
  displayName: 'display_name',
  avatarPath: 'avatar_path',
  avatarFrameId: 'avatar_frame_id',
  titleId: 'title_id',
  bio: 'bio',
  showcaseAchievementIds: 'showcase_achievement_ids',
  freezeTokens: 'freeze_tokens',
  bestStreak: 'best_streak',
  onboardingCompleted: 'onboarding_completed',
} as const satisfies Record<keyof ProfilePatch, string>;

const SELECT_SQL = 'SELECT * FROM profile WHERE id = ?';

export function createProfileRepo(db: DbClient, clock: Clock) {
  async function read(): Promise<Profile | undefined> {
    const row = await db.selectOne(SELECT_SQL, ['me'], profileRowSchema);
    return row ? mapProfileRow(row) : undefined;
  }

  return {
    /**
     * The single local profile. The row is created by the first migration; it is
     * re-created here if something (e.g. a manual reset) removed it.
     */
    async get(): Promise<Profile> {
      const existing = await read();
      if (existing) return existing;
      const now = clock.now().toISOString();
      await db.execute('INSERT OR IGNORE INTO profile (id, created_at, updated_at) VALUES (?, ?, ?)', [
        'me',
        now,
        now,
      ]);
      const created = await read();
      if (!created) throw new Error('Could not create the profile row');
      return created;
    },

    /** Applies a validated partial update and returns the fresh profile. */
    async update(patch: ProfilePatch): Promise<Profile> {
      const valid = profilePatchSchema.parse(patch);
      const fields = (Object.keys(valid) as (keyof ProfilePatch)[]).filter(
        (field) => valid[field] !== undefined,
      );
      if (fields.length === 0) return this.get();

      await this.get(); // make sure the row exists
      const assignments = fields.map((field) => `${COLUMN_BY_FIELD[field]} = ?`);
      const params: SqlParam[] = fields.map((field) => {
        const value = valid[field];
        if (field === 'showcaseAchievementIds') return JSON.stringify(value);
        if (typeof value === 'boolean') return value ? 1 : 0;
        return value as string | number | null;
      });
      await db.execute(`UPDATE profile SET ${assignments.join(', ')}, updated_at = ? WHERE id = ?`, [
        ...params,
        clock.now().toISOString(),
        'me',
      ]);
      return this.get();
    },
  };
}

export type ProfileRepo = ReturnType<typeof createProfileRepo>;
