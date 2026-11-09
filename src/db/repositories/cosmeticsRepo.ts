import { z } from 'zod';
import { COSMETIC_TYPES, unlockSchema, type CosmeticRow } from '@/domain/cosmetics/catalog';
import type { Clock } from '@/domain/time';
import type { DbExecutor } from '../client';

export type { CosmeticRow };

const cosmeticRow = z.object({
  id: z.string(),
  type: z.enum(COSMETIC_TYPES),
  key: z.string(),
  name: z.string(),
  asset: z.string(),
  unlock: z.string(),
  unlocked_at: z.string().nullable(),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function mapRow(row: z.infer<typeof cosmeticRow>): CosmeticRow {
  const asset = parseJson(row.asset);
  const unlock = unlockSchema.safeParse(parseJson(row.unlock));
  return {
    id: row.id,
    type: row.type,
    key: row.key,
    name: row.name,
    asset: typeof asset === 'object' && asset !== null ? (asset as Record<string, unknown>) : {},
    unlock: unlock.success ? unlock.data : { type: 'default' },
    unlockedAt: row.unlocked_at,
  };
}

const CHUNK = 400;

/** The `cosmetics` table: a seeded catalogue plus `unlocked_at` (docs/04-gamification.md §6). */
export function createCosmeticsRepo(db: DbExecutor, clock: Clock) {
  return {
    async list(): Promise<CosmeticRow[]> {
      const rows = await db.select('SELECT * FROM cosmetics ORDER BY type, rowid', [], cosmeticRow);
      return rows.map(mapRow);
    },

    async get(id: string): Promise<CosmeticRow | undefined> {
      const row = await db.selectOne('SELECT * FROM cosmetics WHERE id = ?', [id], cosmeticRow);
      return row ? mapRow(row) : undefined;
    },

    /** Unlocks cosmetics. Returns the ids that were locked before (and are open now). */
    async unlock(ids: readonly string[]): Promise<string[]> {
      const opened: string[] = [];
      for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        const marks = chunk.map(() => '?').join(', ');
        const locked = await db.select(
          `SELECT id FROM cosmetics WHERE unlocked_at IS NULL AND id IN (${marks})`,
          chunk,
          z.object({ id: z.string() }),
        );
        if (locked.length === 0) continue;
        await db.execute(
          `UPDATE cosmetics SET unlocked_at = ? WHERE unlocked_at IS NULL AND id IN (${marks})`,
          [clock.now().toISOString(), ...chunk],
        );
        opened.push(...locked.map((row) => row.id));
      }
      return opened;
    },
  };
}

export type CosmeticsRepo = ReturnType<typeof createCosmeticsRepo>;
