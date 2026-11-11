/**
 * Pure helpers of the theme editor (docs/03-design-system.md §3): duplicating a theme, importing a
 * theme file, and the contrast checks shown while editing.
 */
import { BUILTIN_THEMES, DEFAULT_THEME_BY_MODE } from './builtin';
import { contrastRatio, isHexColor } from './color';
import { resolveThemeTokens } from './resolve';
import {
  themeDefinitionSchema,
  type ThemeDefinition,
  type ThemeMode,
  type TokenKey,
} from './tokens';

export const USER_THEME_PREFIX = 'user-';
/** Exported theme files carry this marker so a random JSON is not mistaken for a theme. */
export const THEME_FILE_FORMAT = 'lifelikegame-theme';

export function isBuiltinThemeId(id: string): boolean {
  return BUILTIN_THEMES.some((theme) => theme.id === id);
}

/** A copy of `source` with every token filled in, so the editor shows real values. */
export function duplicateTheme(source: ThemeDefinition, id: string, name: string): ThemeDefinition {
  return { id, name: name.slice(0, 64), mode: source.mode, tokens: resolveThemeTokens(source) };
}

/** The theme in the file format (`{format, theme}`), complete. */
export function themeToFile(theme: ThemeDefinition): string {
  return JSON.stringify(
    {
      format: THEME_FILE_FORMAT,
      version: 1,
      theme: { ...theme, tokens: resolveThemeTokens(theme) },
    },
    null,
    2,
  );
}

export type ThemeImport = { ok: true; theme: ThemeDefinition } | { ok: false; reason: string };

/**
 * Reads a theme file. Accepts the envelope written by `themeToFile` or a bare theme object (the
 * design-system JSON). The id is always replaced by `newId` so an import never overwrites a
 * built-in or an existing theme.
 */
export function parseThemeFile(text: string, newId: string): ThemeImport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not_json' };
  }
  let candidate: unknown = raw;
  if (raw !== null && typeof raw === 'object' && 'format' in raw && 'theme' in raw) {
    candidate = raw.format === THEME_FILE_FORMAT ? raw.theme : undefined;
  }
  const parsed = themeDefinitionSchema.safeParse({
    ...(candidate !== null && typeof candidate === 'object' ? candidate : {}),
    id: newId,
  });
  if (!parsed.success) return { ok: false, reason: 'not_a_theme' };
  return { ok: true, theme: parsed.data };
}

/** The theme to fall back to when a user theme is deleted while in use. */
export function fallbackThemeId(mode: ThemeMode): string {
  return DEFAULT_THEME_BY_MODE[mode];
}

export interface ContrastCheck {
  id: string;
  foreground: TokenKey;
  background: TokenKey;
  ratio: number | null;
  required: number;
  passes: boolean;
}

const CHECKS: readonly [TokenKey, TokenKey, number][] = [
  ['text', 'bg', 4.5],
  ['text', 'bg-elevated', 4.5],
  ['text-muted', 'bg', 4.5],
  ['text-muted', 'bg-elevated', 4.5],
  ['text-faint', 'bg', 4.5],
  ['text-on-accent', 'accent', 4.5],
  ['accent', 'bg', 3],
  ['ring', 'bg', 3],
];

/** WCAG contrast of the pairs that matter most (only hex colours can be measured). */
export function contrastChecks(theme: ThemeDefinition): ContrastCheck[] {
  const tokens = resolveThemeTokens(theme);
  return CHECKS.map(([foreground, background, required]) => {
    const fg = tokens[foreground];
    const bg = tokens[background];
    const ratio = isHexColor(fg) && isHexColor(bg) ? contrastRatio(fg, bg) : null;
    return {
      id: `${foreground}/${background}`,
      foreground,
      background,
      ratio,
      required,
      passes: ratio === null || ratio >= required,
    };
  });
}
