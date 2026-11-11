/**
 * The user's own themes (docs/03-design-system.md §3 "Theme editor"). Built-in themes live in code
 * (`src/domain/theme/builtin.ts`); this table holds duplicates the user edited and imported files.
 * `tokens` stores `{"mode":"dark|light","values":{…token overrides…}}` (0001_init).
 */
import { z } from 'zod';
import type { Clock } from '@/domain/time';
import {
  themeDefinitionSchema,
  themeModeSchema,
  themeTokensSchema,
  type ThemeDefinition,
} from '@/domain/theme/tokens';
import type { DbExecutor } from '../client';

const rowSchema = z.object({
  id: z.string(),
  name: z.string(),
  tokens: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

const storedTokensSchema = z.object({
  mode: themeModeSchema,
  values: themeTokensSchema.partial(),
});

export interface StoredTheme extends ThemeDefinition {
  createdAt: string;
  updatedAt: string;
}

export interface ThemesRepo {
  /** Every valid user theme, oldest first (a row that no longer validates is skipped). */
  list(): Promise<StoredTheme[]>;
  get(id: string): Promise<StoredTheme | undefined>;
  /** Creates or replaces a theme. */
  save(theme: ThemeDefinition): Promise<void>;
  delete(id: string): Promise<void>;
}

function fromRow(row: z.infer<typeof rowSchema>): StoredTheme | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.tokens);
  } catch {
    return undefined;
  }
  const stored = storedTokensSchema.safeParse(parsed);
  if (!stored.success) return undefined;
  const theme = themeDefinitionSchema.safeParse({
    id: row.id,
    name: row.name,
    mode: stored.data.mode,
    tokens: stored.data.values,
  });
  if (!theme.success) return undefined;
  return { ...theme.data, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function createThemesRepo(db: DbExecutor, clock: Clock): ThemesRepo {
  const nowIso = (): string => clock.now().toISOString();
  return {
    async list() {
      const rows = await db.select(
        'SELECT id, name, tokens, created_at, updated_at FROM themes WHERE is_builtin = 0 ORDER BY created_at, id',
        [],
        rowSchema,
      );
      return rows.map(fromRow).filter((theme): theme is StoredTheme => theme !== undefined);
    },

    async get(id) {
      const row = await db.selectOne(
        'SELECT id, name, tokens, created_at, updated_at FROM themes WHERE id = ? AND is_builtin = 0',
        [id],
        rowSchema,
      );
      return row ? fromRow(row) : undefined;
    },

    async save(theme) {
      const valid = themeDefinitionSchema.parse(theme);
      const tokens = JSON.stringify({ mode: valid.mode, values: valid.tokens });
      const at = nowIso();
      await db.execute(
        `INSERT INTO themes (id, name, is_builtin, tokens, created_at, updated_at)
         VALUES (?, ?, 0, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, tokens = excluded.tokens,
                                        updated_at = excluded.updated_at`,
        [valid.id, valid.name, tokens, at, at],
      );
    },

    async delete(id) {
      await db.execute('DELETE FROM themes WHERE id = ? AND is_builtin = 0', [id]);
    },
  };
}
