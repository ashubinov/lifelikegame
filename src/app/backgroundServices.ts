/**
 * Long-lived services that run for the whole session: the activity log, query invalidation, the
 * DayRollover loop, the notes vault and the desktop integration (reminders, tray, hotkeys). Started once from `bootstrap`; each piece talks to the rest only through
 * the bus and the database.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { Repositories } from '@/db/instance';
import { getAchievementEngine } from '@/features/achievements/actions';
import { getAiRuntime } from '@/features/ai/runtime';
import { followVaultSettings, startVault, stopVault } from '@/features/notes/runtime';
import { useSettingsStore } from '@/features/settings/store';
import { installActivityLog } from '@/services/activityLog';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { createDayRollover } from '@/services/dayRollover';
import { logger } from '@/services/logger';
import { installQueryInvalidation } from '@/services/queryInvalidation';
import { startSystemServices } from './systemServices';

/** Returns a function that stops everything (used by tests and hot reload). */
export function startBackgroundServices(repos: Repositories, queryClient: QueryClient): () => void {
  const getSettings = () => useSettingsStore.getState().settings;
  const timeZone = systemTimeZone();

  const stopInvalidation = installQueryInvalidation(queryClient, bus);
  const stopActivity = installActivityLog({
    repos,
    bus,
    clock: systemClock,
    getSettings,
    timeZone,
    onError: (error) => {
      logger.error('activity log write failed', error);
    },
  });

  const rollover = createDayRollover({ repos, clock: systemClock, getSettings, timeZone, bus });
  const stopRollover = rollover.start((error) => {
    logger.error('day rollover failed', error);
  });

  // Seeds the built-in achievements, opens level-based cosmetics and catches up on rules that
  // were already satisfied; after that the engine follows the bus.
  let stopAchievements: (() => void) | undefined;
  let stopped = false;
  getAchievementEngine()
    .start()
    .then((stop) => {
      if (stopped) stop();
      else stopAchievements = stop;
    })
    .catch((error: unknown) => {
      logger.error('achievement engine failed to start', error);
    });

  // Proposals nobody decided on for a week are marked expired (they can still be applied).
  getAiRuntime()
    .proposals.expireStale()
    .catch((error: unknown) => {
      logger.error('expiring AI proposals failed', error);
    });

  // The vault (notes index, watcher, mirror notes) opens in the background: the app is usable at
  // once and the Notes page shows progress until the first scan is done.
  const stopFollowingVault = followVaultSettings();
  void startVault();

  // Reminders, the tray, global hotkeys, autostart and the Quick Add window (M9).
  const stopSystem = startSystemServices(repos);

  return () => {
    stopSystem();
    stopFollowingVault();
    stopVault();
    stopped = true;
    stopAchievements?.();
    stopRollover();
    stopActivity();
    stopInvalidation();
  };
}
