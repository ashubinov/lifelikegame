/**
 * The focus service bound to the real app. Components call `focusActions`; every call is
 * error-safe (a failure becomes a toast).
 */
import { getRepos } from '@/db/instance';
import { getI18n } from '@/i18n';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { logger } from '@/services/logger';
import { toast } from '@/ui/toast/toastStore';
import { useSettingsStore } from '../settings/store';
import { FocusError, createFocusService, type FocusResult, type FocusService } from './service';

let service: FocusService | undefined;

export function getFocusService(): FocusService {
  service ??= createFocusService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
  });
  return service;
}

/** Test seam. */
export function resetFocusService(): void {
  service = undefined;
}

function report(error: unknown): void {
  const { t } = getI18n();
  if (error instanceof FocusError) {
    toast.error(t(`dashboard:focus.errors.${error.code}`));
    return;
  }
  logger.warn('focus action failed', error);
  toast.error(t('dashboard:focus.errors.failed'));
}

export const focusActions = {
  start: async (taskId: string | null, minutes?: number): Promise<boolean> => {
    try {
      await getFocusService().start({ taskId, minutes });
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  },
  stop: async (): Promise<FocusResult | undefined> => {
    try {
      return await getFocusService().finish('stop');
    } catch (error) {
      report(error);
      return undefined;
    }
  },
  /** Finishes a session whose time ran out (start-up, or the timer firing). */
  finishIfDue: async (): Promise<FocusResult | undefined> => {
    try {
      return await getFocusService().finishIfDue();
    } catch (error) {
      logger.warn('focus restore failed', error);
      return undefined;
    }
  },
};
