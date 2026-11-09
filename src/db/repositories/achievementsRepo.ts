import { z } from 'zod';
import { MANUAL_CRITERIA, safeParseCriteria, type Criteria } from '@/domain/achievements/dsl';
import {
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_SOURCES,
  RARITIES,
  type Achievement,
} from '@/domain/achievements/types';
import type { Clock } from '@/domain/time';
import { newId } from '@/lib/id';
import type { DbExecutor, SqlParam } from '../client';
import { bool01 } from '../schemas/common';

const achievementRow = z.object({
  id: z.string(),
  key: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  icon: z.string(),
  rarity: z.enum(RARITIES).catch('common'),
  category: z.enum(ACHIEVEMENT_CATEGORIES).catch('custom'),
  criteria: z.string(),
  hidden: bool01,
  xp_reward: z.number().int(),
  reward_cosmetic_id: z.string().nullable(),
  goal_id: z.string().nullable(),
  skill_id: z.string().nullable(),
  tree_id: z.string().nullable(),
  source: z.enum(ACHIEVEMENT_SOURCES).catch('user'),
  proposal_id: z.string().nullable(),
  progress_current: z.number().nullable(),
  progress_target: z.number().nullable(),
  unlocked_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

function parseStoredCriteria(text: string): Criteria {
  try {
    return safeParseCriteria(JSON.parse(text)) ?? MANUAL_CRITERIA;
  } catch {
    // A damaged value must not break the whole gallery: it becomes a manual achievement.
    return MANUAL_CRITERIA;
  }
}

function mapRow(row: z.infer<typeof achievementRow>): Achievement {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    description: row.description,
    icon: row.icon,
    rarity: row.rarity,
    category: row.category,
    criteria: parseStoredCriteria(row.criteria),
    hidden: row.hidden,
    xpReward: row.xp_reward,
    rewardCosmeticId: row.reward_cosmetic_id,
    goalId: row.goal_id,
    skillId: row.skill_id,
    treeId: row.tree_id,
    source: row.source,
    proposalId: row.proposal_id,
    progressCurrent: row.progress_current,
    progressTarget: row.progress_target,
    unlockedAt: row.unlocked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

/** Everything needed to write a definition (built-in refresh, user and AI achievements). */
export interface AchievementDefinition {
  id?: string;
  key: string | null;
  title: string;
  description: string;
  icon: string;
  rarity: Achievement['rarity'];
  category: Achievement['category'];
  criteria: Criteria;
  hidden: boolean;
  xpReward: number;
  rewardCosmeticId: string | null;
  goalId?: string | null;
  skillId?: string | null;
  treeId?: string | null;
  source: Achievement['source'];
  proposalId?: string | null;
}

export type AchievementPatch = Partial<
  Pick<
    AchievementDefinition,
    | 'title'
    | 'description'
    | 'icon'
    | 'rarity'
    | 'category'
    | 'criteria'
    | 'hidden'
    | 'xpReward'
    | 'rewardCosmeticId'
    | 'goalId'
    | 'skillId'
    | 'treeId'
  >
>;

const COLUMNS: Record<keyof AchievementPatch, string> = {
  title: 'title',
  description: 'description',
  icon: 'icon',
  rarity: 'rarity',
  category: 'category',
  criteria: 'criteria',
  hidden: 'hidden',
  xpReward: 'xp_reward',
  rewardCosmeticId: 'reward_cosmetic_id',
  goalId: 'goal_id',
  skillId: 'skill_id',
  treeId: 'tree_id',
};

function toParam(field: keyof AchievementPatch, value: unknown): SqlParam {
  if (field === 'criteria') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value as SqlParam;
}

/** The `achievements` table (docs/02-data-model.md). Unlocking is permanent. */
export function createAchievementsRepo(db: DbExecutor, clock: Clock) {
  return {
    async get(id: string): Promise<Achievement | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM achievements WHERE id = ?',
        [id],
        achievementRow,
      );
      return row ? mapRow(row) : undefined;
    },

    async getByKey(key: string): Promise<Achievement | undefined> {
      const row = await db.selectOne(
        'SELECT * FROM achievements WHERE key = ?',
        [key],
        achievementRow,
      );
      return row ? mapRow(row) : undefined;
    },

    /** Live achievements, unlocked ones last-unlocked-first is the caller's business. */
    async list(): Promise<Achievement[]> {
      const rows = await db.select(
        'SELECT * FROM achievements WHERE deleted_at IS NULL ORDER BY created_at, id',
        [],
        achievementRow,
      );
      return rows.map(mapRow);
    },

    /** Live achievements that are still locked (what the engine evaluates). */
    async listLocked(): Promise<Achievement[]> {
      const rows = await db.select(
        `SELECT * FROM achievements
          WHERE deleted_at IS NULL AND unlocked_at IS NULL ORDER BY created_at, id`,
        [],
        achievementRow,
      );
      return rows.map(mapRow);
    },

    async insert(input: AchievementDefinition): Promise<string> {
      const id = input.id ?? newId(clock.now());
      const now = clock.now().toISOString();
      await db.execute(
        `INSERT INTO achievements (
           id, key, title, description, icon, rarity, category, criteria, hidden, xp_reward,
           reward_cosmetic_id, goal_id, skill_id, tree_id, source, proposal_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.key,
          input.title,
          input.description,
          input.icon,
          input.rarity,
          input.category,
          JSON.stringify(input.criteria),
          input.hidden ? 1 : 0,
          input.xpReward,
          input.rewardCosmeticId,
          input.goalId ?? null,
          input.skillId ?? null,
          input.treeId ?? null,
          input.source,
          input.proposalId ?? null,
          now,
          now,
        ],
      );
      return id;
    },

    async update(id: string, patch: AchievementPatch): Promise<void> {
      const fields = (Object.keys(patch) as (keyof AchievementPatch)[]).filter(
        (field) => patch[field] !== undefined,
      );
      if (fields.length === 0) return;
      await db.execute(
        `UPDATE achievements SET ${fields.map((f) => `${COLUMNS[f]} = ?`).join(', ')}, updated_at = ?
          WHERE id = ?`,
        [...fields.map((f) => toParam(f, patch[f])), clock.now().toISOString(), id],
      );
    },

    /** Caches the progress bar values. Skips the write when nothing changed. */
    async setProgress(id: string, current: number | null, target: number | null): Promise<void> {
      await db.execute(
        `UPDATE achievements SET progress_current = ?, progress_target = ?
          WHERE id = ? AND (progress_current IS NOT ? OR progress_target IS NOT ?)`,
        [current, target, id, current, target],
      );
    },

    /** Unlocks an achievement once. Returns `false` when it was already unlocked (or is gone). */
    async markUnlocked(id: string): Promise<boolean> {
      const result = await db.execute(
        `UPDATE achievements SET unlocked_at = ?, updated_at = ?
          WHERE id = ? AND unlocked_at IS NULL AND deleted_at IS NULL`,
        [clock.now().toISOString(), clock.now().toISOString(), id],
      );
      return result.rowsAffected > 0;
    },

    async softDelete(id: string): Promise<void> {
      await db.execute('UPDATE achievements SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        clock.now().toISOString(),
        clock.now().toISOString(),
        id,
      ]);
    },

    async restore(id: string): Promise<void> {
      await db.execute('UPDATE achievements SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
        clock.now().toISOString(),
        id,
      ]);
    },
  };
}

export type AchievementsRepo = ReturnType<typeof createAchievementsRepo>;
