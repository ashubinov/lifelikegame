import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { modeAfterThemeChoice } from '@/domain/theme/resolve';
import { setSettings } from './actions';
import { useSettingsStore } from './store';

/**
 * Picks a theme. If the theme belongs to the other colour mode, `appearance.mode` follows
 * (unless it is `system`), so the user immediately sees what they chose.
 */
export function chooseTheme(themeId: string): Promise<void> {
  const theme = BUILTIN_THEMES.find((candidate) => candidate.id === themeId);
  if (!theme) return Promise.reject(new Error(`Unknown theme "${themeId}"`));
  const mode = modeAfterThemeChoice(useSettingsStore.getState().settings['appearance.mode'], theme);
  return setSettings({ 'appearance.theme_id': theme.id, 'appearance.mode': mode });
}
