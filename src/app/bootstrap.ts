/**
 * Start-up sequence. Order matters:
 *  1. i18n first (default language), so even a fatal error screen can be translated;
 *  2. the default theme, so nothing is ever unstyled;
 *  3. the database (applies pending migrations) and the stored settings;
 *  4. the stored language, the native tray flag and tray labels;
 *  5. the background services (activity log, query invalidation, day rollover).
 */
import { QueryClient } from '@tanstack/react-query';
import { initDatabase, type Repositories } from '@/db/instance';
import { verifyConnectionAffinity } from '@/db/diagnostics';
import { useSettingsStore } from '@/features/settings/store';
import { loadUserThemes } from '@/features/themes/actions';
import { DEFAULT_LANGUAGE, initI18n, setLanguage } from '@/i18n';
import { getBuiltinTheme, DEFAULT_THEME_ID } from '@/domain/theme/builtin';
import { buildCssVariables } from '@/domain/theme/resolve';
import { defaultSettings } from '@/domain/settings/schema';
import { systemClock } from '@/services/clock';
import { installGlobalErrorLogging, logger } from '@/services/logger';
import { applyTheme } from '@/ui/theme/applyTheme';
import { startBackgroundServices } from './backgroundServices';
import { installSettingsEffects, syncMinimizeToTray, syncTrayLabels } from './settingsEffects';

export interface BootResult {
  queryClient: QueryClient;
  repos: Repositories;
}

function applyDefaultTheme(): void {
  const theme = getBuiltinTheme(DEFAULT_THEME_ID);
  if (!theme) return;
  const settings = defaultSettings();
  const variables = buildCssVariables(
    theme,
    {
      accentOverride: settings['appearance.accent_override'],
      fontFamily: settings['appearance.font_family'],
      fontSize: settings['appearance.font_size'],
      lineHeight: settings['appearance.line_height'],
      density: settings['appearance.density'],
      radiusScale: settings['appearance.radius_scale'],
      glassOpacity: settings['appearance.glass_opacity'],
      glassBlur: settings['appearance.glass_blur'],
      motion: 'full',
    },
    { prefersReducedMotion: false },
  );
  applyTheme(document.documentElement, {
    variables,
    themeId: theme.id,
    mode: theme.mode,
    motion: 'full',
  });
}

export async function bootstrap(): Promise<BootResult> {
  installGlobalErrorLogging();
  await initI18n(DEFAULT_LANGUAGE);
  applyDefaultTheme();

  const repos = await initDatabase(systemClock);
  const loaded = await repos.settings.load();
  if (loaded.invalidKeys.length > 0 || loaded.corruptKeys.length > 0) {
    // Names only: values might be personal.
    logger.warn('some stored settings were invalid and fell back to defaults', {
      invalid: loaded.invalidKeys,
      corrupt: loaded.corruptKeys,
    });
  }
  useSettingsStore.getState().hydrate(loaded.settings);
  // The user's own themes, before the first render, so a custom theme never flashes the default.
  await loadUserThemes().catch((error: unknown) => {
    logger.error('loading user themes failed', error);
  });

  if (loaded.settings['general.language'] !== DEFAULT_LANGUAGE) {
    await setLanguage(loaded.settings['general.language']);
  }
  installSettingsEffects();
  await Promise.all([syncMinimizeToTray(), syncTrayLabels()]);

  if (import.meta.env.DEV) {
    // The app runs on one connection; this proves BEGIN…COMMIT stays on it (a regression guard).
    void verifyConnectionAffinity(repos.db).then((report) => {
      if (report.ok)
        logger.info('db connection-affinity check passed', { iterations: report.iterations });
      else logger.error('db connection-affinity check FAILED', report);
    });
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } },
  });
  startBackgroundServices(repos, queryClient);
  logger.info('app started');
  return { queryClient, repos };
}
