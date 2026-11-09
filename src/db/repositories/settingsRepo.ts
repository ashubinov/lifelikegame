import type { Clock } from '@/domain/time';
import {
  assertSettingValue,
  parseSettings,
  type ParsedSettings,
  type SettingKey,
  type SettingValue,
  type Settings,
} from '@/domain/settings/schema';
import type { DbClient, DbExecutor } from '../client';
import { settingRowSchema } from '../schemas/settings';

export interface LoadedSettings extends ParsedSettings {
  /** Stored keys whose JSON text could not even be parsed (their default is used). */
  corruptKeys: string[];
}

export type SettingsPatch = { [K in SettingKey]?: SettingValue<K> };

const UPSERT_SQL = `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

export function createSettingsRepo(db: DbClient, clock: Clock) {
  function upsert(executor: DbExecutor, key: SettingKey, value: unknown): Promise<unknown> {
    return executor.execute(UPSERT_SQL, [key, JSON.stringify(value), clock.now().toISOString()]);
  }

  return {
    /** Reads every stored setting and merges it over the defaults. */
    async load(): Promise<LoadedSettings> {
      const rows = await db.select(
        'SELECT key, value, updated_at FROM settings',
        [],
        settingRowSchema,
      );
      const raw: Record<string, unknown> = {};
      const corruptKeys: string[] = [];
      for (const row of rows) {
        try {
          raw[row.key] = JSON.parse(row.value) as unknown;
        } catch {
          corruptKeys.push(row.key);
        }
      }
      return { ...parseSettings(raw), corruptKeys };
    },

    /** Validates and stores one setting. Throws (and writes nothing) when the value is invalid. */
    async set<K extends SettingKey>(key: K, value: SettingValue<K>): Promise<void> {
      const valid = assertSettingValue(key, value);
      await upsert(db, key, valid);
    },

    /** Validates every entry first, then writes them all in one transaction. */
    async setMany(patch: SettingsPatch): Promise<void> {
      const entries = (Object.keys(patch) as SettingKey[])
        .filter((key) => patch[key] !== undefined)
        .map((key) => [key, assertSettingValue(key, patch[key])] as const);
      if (entries.length === 0) return;
      // ONE statement: SQLite applies it atomically, so no BEGIN … COMMIT (and no dependence on the
      // SQL plugin's pool handing every statement of a transaction to the same connection).
      const at = clock.now().toISOString();
      const rows = entries.map(() => '(?, ?, ?)').join(', ');
      await db.execute(
        `INSERT INTO settings (key, value, updated_at) VALUES ${rows}
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        entries.flatMap(([key, value]) => [key, JSON.stringify(value), at]),
      );
    },

    /** Removes the stored value so the key falls back to its default. */
    async reset(...keys: SettingKey[]): Promise<void> {
      if (keys.length === 0) return;
      await db.execute(
        `DELETE FROM settings WHERE key IN (${keys.map(() => '?').join(', ')})`,
        keys,
      );
    },
  };
}

export type SettingsRepo = ReturnType<typeof createSettingsRepo>;
export type { Settings };
