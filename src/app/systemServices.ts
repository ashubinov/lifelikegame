/**
 * Desktop integration of M9 (docs/features/notifications-tray-hotkeys.md), started once from
 * `backgroundServices`:
 *  - the reminder scheduler and what a click / snooze on its toasts does;
 *  - the tray: its actions (focus, pause notifications) and the live tooltip;
 *  - the one-time "still running in the tray" hint;
 *  - level-ups and achievements as toasts while the window is hidden (opt-in);
 *  - global hotkeys and "start with Windows", kept in step with the settings;
 *  - the Quick Add window's channel: it parses nothing itself, the main window creates the task.
 */
import { emitTo, listen } from '@tauri-apps/api/event';
import type { Repositories } from '@/db/instance';
import { HOTKEY_ACTIONS, effectiveBindings, toAccelerator } from '@/domain/hotkeyCatalog';
import { breakRemainingSeconds } from '@/domain/focus/cycle';
import { remainingSeconds } from '@/domain/focus/rules';
import { quietWindowEnd } from '@/domain/reminders/plan';
import { getLogicalDate } from '@/domain/time';
import { focusActions, getFocusService } from '@/features/focus/actions';
import { setSetting } from '@/features/settings/actions';
import { useSettingsStore } from '@/features/settings/store';
import { taskActions } from '@/features/tasks/actions';
import { createTaskFromText } from '@/features/tasks/quickAddText';
import { getI18n } from '@/i18n';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { logger } from '@/services/logger';
import { createScheduler, SNOOZE_ACTIONS, type SnoozeAction } from '@/services/scheduler';
import { systemService, useGlobalShortcutStatus } from '@/services/system';
import { toast } from '@/ui/toast/toastStore';

const t = (key: string, options?: Record<string, unknown>): string =>
  (getI18n().t as unknown as (key: string, options?: Record<string, unknown>) => string)(
    key,
    options,
  );

const settings = () => useSettingsStore.getState().settings;

function pausedUntil(): Date | null {
  const value = settings()['notifications.paused_until'];
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) || at.getTime() <= systemClock.now().getTime() ? null : at;
}

async function navigateTo(route: string): Promise<void> {
  const { router } = await import('./router');
  await router.navigate({ to: route });
}

/** Applies the global hotkeys from the settings and records which ones worked. */
export async function syncGlobalShortcuts(): Promise<void> {
  const bindings = effectiveBindings(settings()['hotkeys.bindings']);
  const list = HOTKEY_ACTIONS.filter((action) => action.scope === 'global').map((action) => ({
    id: action.id,
    accelerator: toAccelerator(bindings.get(action.id) ?? '') ?? '',
  }));
  const results = await systemService.setGlobalShortcuts(list);
  useGlobalShortcutStatus.setState({ results });
}

async function syncAutostart(): Promise<void> {
  const wanted = settings()['general.autostart'];
  const actual = await systemService.getAutostart();
  if (actual === null || actual === wanted) return;
  try {
    await systemService.setAutostart(wanted);
  } catch (error) {
    logger.warn('autostart could not be changed', error);
    toast.error(t('settings:general.autostart.failed'));
  }
}

export function startSystemServices(repos: Repositories): () => void {
  const timeZone = systemTimeZone();
  const offs: (() => void)[] = [];

  // ---- Reminders ----
  const scheduler = createScheduler({
    repos,
    clock: systemClock,
    getSettings: settings,
    timeZone,
    bus,
    t,
    notify: (input) => systemService.notify(input),
    pausedUntil,
    onError: (error) => {
      logger.warn('reminder scheduler failed', error);
    },
  });
  offs.push(scheduler.start());

  offs.push(
    systemService.onNotificationAction((event) => {
      void (async () => {
        if (event.action && (SNOOZE_ACTIONS as readonly string[]).includes(event.action)) {
          await scheduler.snooze(event.id, event.action as SnoozeAction);
          return;
        }
        if (event.id.startsWith('celebrate:') || event.id === 'tray-hint') return;
        const reminder = await repos.reminders.get(event.id);
        if (reminder?.route) await navigateTo(reminder.route);
      })().catch((error: unknown) => {
        logger.warn('notification action failed', error);
      });
    }),
  );

  // ---- Tray ----
  offs.push(
    systemService.onTrayAction((action) => {
      void (async () => {
        if (action === 'focus') {
          const active = await getFocusService().current();
          if (active) await systemService.showMainWindow();
          else await focusActions.start(null);
          return;
        }
        if (action === 'resume') {
          await setSetting('notifications.paused_until', null);
          toast.show({ title: t('shell:notify.resumed') });
          return;
        }
        const now = systemClock.now();
        const until =
          action === 'pause_hour'
            ? new Date(now.getTime() + 3_600_000)
            : quietWindowEnd(now, timeZone, settings()['notifications.quiet_end']);
        await setSetting('notifications.paused_until', until.toISOString());
        toast.show({
          title: t(
            action === 'pause_hour' ? 'shell:notify.paused_hour' : 'shell:notify.paused_morning',
          ),
        });
      })().catch((error: unknown) => {
        logger.warn('tray action failed', error);
      });
    }),
  );

  let lastTooltip = '';
  const refreshTooltip = async (): Promise<void> => {
    const now = systemClock.now().getTime();
    const active = await repos.focus.findActive();
    const pause = settings()['focus.break'];
    let tooltip: string;
    if (active) {
      const minutes = Math.ceil(
        remainingSeconds(Date.parse(active.startedAt), active.plannedMinutes, now) / 60,
      );
      tooltip = `LifeLikeGame — ${t('shell:tray.tooltip_focus', { minutes })}`;
    } else if (pause) {
      const minutes = Math.ceil(breakRemainingSeconds(pause, now) / 60);
      tooltip = `LifeLikeGame — ${t('shell:tray.tooltip_break', { minutes })}`;
    } else {
      const today = getLogicalDate(
        systemClock.now(),
        settings()['general.day_start_hour'],
        timeZone,
      );
      const left = (await repos.tasks.listRollable(today)).filter(
        (task) => task.parentTaskId === null,
      ).length;
      tooltip =
        left > 0 ? t('shell:tray.tooltip_tasks', { count: left }) : t('shell:tray.tooltip_done');
    }
    if (tooltip !== lastTooltip) {
      lastTooltip = tooltip;
      await systemService.setTrayTooltip(tooltip);
    }
  };
  const tooltipTick = (): void => {
    refreshTooltip().catch((error: unknown) => {
      logger.warn('tray tooltip failed', error);
    });
  };
  tooltipTick();
  const tooltipTimer = setInterval(tooltipTick, 30_000);
  offs.push(() => {
    clearInterval(tooltipTimer);
  });
  for (const type of [
    'task.created',
    'task.completed',
    'task.uncompleted',
    'task.deleted',
    'task.updated',
    'focus.session_started',
    'focus.session_ended',
    'day.closed',
  ] as const) {
    offs.push(bus.on(type, tooltipTick));
  }
  offs.push(
    bus.on('settings.changed', (event) => {
      if (event.key === 'focus.break' || event.key === 'general.language') tooltipTick();
    }),
  );

  // ---- The window was closed into the tray: a one-time hint ----
  offs.push(
    systemService.onHiddenToTray(() => {
      if (settings()['notifications.tray_hint_shown']) return;
      void systemService
        .notify({
          id: 'tray-hint',
          title: t('shell:tray.hint_title'),
          body: t('shell:tray.hint_body'),
        })
        .then(() => setSetting('notifications.tray_hint_shown', true))
        .catch((error: unknown) => {
          logger.warn('tray hint failed', error);
        });
    }),
  );

  // ---- Celebrations while hidden (opt-in) ----
  const celebrate = (id: string, title: string, body: string): void => {
    if (!settings()['notifications.celebrate_when_hidden']) return;
    void systemService.isWindowVisible().then((visible) => {
      if (!visible) void systemService.notify({ id: `celebrate:${id}`, title, body });
    });
  };
  offs.push(
    bus.on('level.up', (event) => {
      celebrate(
        `level-${String(event.to)}`,
        t('shell:notify.level_up', { level: event.to }),
        `+XP`,
      );
    }),
    bus.on('achievement.unlocked', (event) => {
      celebrate(event.achievementId, t('shell:notify.achievement'), `+${String(event.xp)} XP`);
    }),
  );

  // ---- Global hotkeys and autostart ----
  void syncGlobalShortcuts();
  void syncAutostart();
  offs.push(
    bus.on('settings.changed', (event) => {
      if (event.key === 'hotkeys.bindings') void syncGlobalShortcuts();
      if (event.key === 'general.autostart') void syncAutostart();
    }),
  );

  // ---- The Quick Add window ----
  if (systemService.isAvailable()) {
    const unlisteners: Promise<() => void>[] = [
      listen('quick-add:hello', () => {
        const root = document.documentElement;
        void emitTo('quick-add', 'quick-add:init', {
          style: root.style.cssText,
          className: root.className,
          dataset: Object.fromEntries(Object.entries(root.dataset)),
          language: settings()['general.language'],
          today: getLogicalDate(systemClock.now(), settings()['general.day_start_hour'], timeZone),
          weekStart: settings()['general.week_start'],
        });
      }),
      listen<{ text: string; requestId: string }>('quick-add:submit', (event) => {
        void (async () => {
          const today = getLogicalDate(
            systemClock.now(),
            settings()['general.day_start_hour'],
            timeZone,
          );
          const task = await createTaskFromText(
            {
              repos,
              create: (parsed, options, day) =>
                taskActions.createFromQuickAdd(parsed, options, day),
            },
            event.payload.text,
            today,
            settings(),
          );
          await emitTo('quick-add', 'quick-add:result', {
            requestId: event.payload.requestId,
            ok: task !== undefined,
            title: task?.title ?? null,
          });
        })().catch((error: unknown) => {
          logger.warn('quick add from the global window failed', error);
          void emitTo('quick-add', 'quick-add:result', {
            requestId: event.payload.requestId,
            ok: false,
            title: null,
          });
        });
      }),
    ];
    offs.push(() => {
      for (const promise of unlisteners)
        void promise.then((off) => {
          off();
        });
    });
  }

  return () => {
    for (const off of offs) off();
  };
}
