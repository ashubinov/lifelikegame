/**
 * Theme editor actions (docs/03-design-system.md §3): duplicate, edit, delete, export and import
 * the user's own themes. Each write goes to the `themes` table and the in-memory store together.
 */
import { getRepos } from '@/db/instance';
import type { ThemeDefinition } from '@/domain/theme/tokens';
import {
  duplicateTheme,
  fallbackThemeId,
  parseThemeFile,
  themeToFile,
  USER_THEME_PREFIX,
} from '@/domain/theme/userThemes';
import { setSettings } from '@/features/settings/actions';
import { useSettingsStore } from '@/features/settings/store';
import { newId } from '@/lib/id';
import { bus } from '@/services/bus';
import { dataFiles } from '@/services/dataFiles';
import { logger } from '@/services/logger';
import { findTheme, useUserThemes } from './store';

/** Reads the user's themes into the store (bootstrap, after an import). */
export async function loadUserThemes(): Promise<void> {
  const themes = await getRepos().themes.list();
  useUserThemes
    .getState()
    .set(themes.map(({ id, name, mode, tokens }) => ({ id, name, mode, tokens })));
}

export async function duplicate(sourceId: string, name: string): Promise<ThemeDefinition> {
  const source = findTheme(sourceId);
  if (!source) throw new Error(`Unknown theme "${sourceId}"`);
  const theme = duplicateTheme(source, `${USER_THEME_PREFIX}${newId()}`, name);
  await getRepos().themes.save(theme);
  useUserThemes.getState().upsert(theme);
  bus.emit({ type: 'themes.changed' });
  return theme;
}

/** Saves an edited user theme (the store first, so the preview is instant). */
export async function saveTheme(theme: ThemeDefinition): Promise<void> {
  useUserThemes.getState().upsert(theme);
  await getRepos().themes.save(theme);
  bus.emit({ type: 'themes.changed' });
}

export async function deleteTheme(id: string): Promise<void> {
  const theme = findTheme(id);
  await getRepos().themes.delete(id);
  useUserThemes.getState().remove(id);
  const settings = useSettingsStore.getState().settings;
  if (settings['appearance.theme_id'] === id) {
    await setSettings({ 'appearance.theme_id': fallbackThemeId(theme?.mode ?? 'dark') });
  }
  bus.emit({ type: 'themes.changed' });
}

function fileSlug(name: string): string {
  const slug = name
    .trim()
    .replace(/[^\p{L}\p{N}\- _]/gu, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return slug || 'theme';
}

/** Saves the theme as a `.json` file. Returns the path (null = cancelled). */
export function exportTheme(id: string): Promise<string | null> {
  const theme = findTheme(id);
  if (!theme) return Promise.reject(new Error(`Unknown theme "${id}"`));
  return dataFiles.saveJson(`theme-${fileSlug(theme.name)}.json`, themeToFile(theme));
}

export type ImportThemeResult =
  { ok: true; theme: ThemeDefinition } | { ok: false; reason: string } | null;

/** Picks a theme file and adds it as a new user theme. `null` = cancelled. */
export async function importTheme(): Promise<ImportThemeResult> {
  const text = await dataFiles.pickJson();
  if (text === null) return null;
  const parsed = parseThemeFile(text, `${USER_THEME_PREFIX}${newId()}`);
  if (!parsed.ok) {
    logger.warn('theme import refused', { reason: parsed.reason });
    return parsed;
  }
  await getRepos().themes.save(parsed.theme);
  useUserThemes.getState().upsert(parsed.theme);
  bus.emit({ type: 'themes.changed' });
  return parsed;
}
