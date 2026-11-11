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
import { breakAfter, cycleAfterBreak, type BreakKind } from '@/domain/focus/cycle';
import { setSetting } from '../settings/actions';
import { useSettingsStore } from '../settings/store';
import { useFocusMode } from './modeStore';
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

const settings = () => useSettingsStore.getState().settings;

export const focusActions = {
  start: async (taskId: string | null, minutes?: number): Promise<boolean> => {
    try {
      // A new session ends the break that was running.
      if (settings()['focus.break'] !== null) await setSetting('focus.break', null);
      await getFocusService().start({ taskId, minutes });
      useFocusMode.getState().setLastTask(taskId);
      if (settings()['focus.overlay_on_start']) useFocusMode.getState().setOverlay(true);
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
  /**
   * F on a task, the row menu, the tray: stops the session of that task, or starts one on it
   * (another task's session is reported, never silently replaced).
   */
  toggleForTask: async (taskId: string | null): Promise<void> => {
    const active = await getFocusService().current();
    if (active) {
      if (active.taskId === taskId || taskId === null) await focusActions.stop();
      else report(new FocusError('already_running'));
      return;
    }
    await focusActions.start(taskId);
  },

  /**
   * After a finished session: counts it in the cycle and returns the break that follows (started
   * at once when `focus.auto_start_breaks` is on).
   */
  afterSession: async (): Promise<{ kind: BreakKind; minutes: number; started: boolean }> => {
    const s = settings();
    const count = s['focus.cycle_count'] + 1;
    await setSetting('focus.cycle_count', Math.min(100, count));
    const next = breakAfter(count, {
      shortMinutes: s['focus.short_break_minutes'],
      longMinutes: s['focus.long_break_minutes'],
      longEvery: s['focus.long_break_every'],
    });
    if (s['focus.auto_start_breaks']) {
      await focusActions.startBreak(next.kind, next.minutes);
      return { ...next, started: true };
    }
    return { ...next, started: false };
  },

  startBreak: async (kind: BreakKind, minutes: number): Promise<void> => {
    try {
      await setSetting('focus.break', {
        kind,
        minutes,
        startedAt: systemClock.now().toISOString(),
      });
      await setSetting('focus.cycle_count', cycleAfterBreak(kind, settings()['focus.cycle_count']));
    } catch (error) {
      report(error);
    }
  },

  endBreak: async (): Promise<void> => {
    try {
      await setSetting('focus.break', null);
    } catch (error) {
      report(error);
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
