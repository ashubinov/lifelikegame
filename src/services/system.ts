/**
 * Desktop integration added in M9 (docs/features/notifications-tray-hotkeys.md): toasts, the tray
 * menu's actions and tooltip, global hotkeys, autostart and the Quick Add window. Every call is a
 * safe no-op outside the desktop shell (tests, a browser preview).
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { create } from 'zustand';
import { logger } from './logger';

export interface NotifyButton {
  label: string;
  action: string;
}

export interface NotificationActionEvent {
  id: string;
  /** `null` for a click on the toast body. */
  action: string | null;
}

export type TrayAction = 'focus' | 'pause_hour' | 'pause_morning' | 'resume';

export interface GlobalBindingResult {
  id: string;
  ok: boolean;
  error: string | null;
}

function subscribe(event: string, handler: (payload: unknown) => void): () => void {
  if (!isTauri()) return () => undefined;
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  listen(event, (e) => {
    handler(e.payload);
  })
    .then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    })
    .catch((error: unknown) => {
      logger.warn(`system: listening to ${event} failed`, error);
    });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export const systemService = {
  isAvailable: (): boolean => isTauri(),

  /** Shows a Windows toast. Returns `false` when it could not be shown. */
  async notify(input: {
    id: string;
    title: string;
    body: string;
    buttons?: NotifyButton[];
  }): Promise<boolean> {
    if (!isTauri()) return false;
    try {
      await invoke('notify_show', {
        id: input.id,
        title: input.title,
        body: input.body,
        buttons: input.buttons ?? [],
      });
      return true;
    } catch (error) {
      logger.warn('notification failed', error);
      return false;
    }
  },

  onNotificationAction: (handler: (event: NotificationActionEvent) => void) =>
    subscribe('notification-action', (payload) => {
      handler(payload as NotificationActionEvent);
    }),

  onTrayAction: (handler: (action: TrayAction) => void) =>
    subscribe('tray-action', (payload) => {
      handler((payload as { action: TrayAction }).action);
    }),

  onHiddenToTray: (handler: () => void) => subscribe('window-hidden-to-tray', handler),

  async setTrayTooltip(tooltip: string): Promise<void> {
    if (!isTauri()) return;
    try {
      await invoke('set_tray_tooltip', { tooltip });
    } catch (error) {
      logger.warn('tray tooltip failed', error);
    }
  },

  /** Registers the global hotkeys; every binding reports whether it worked. */
  async setGlobalShortcuts(
    bindings: { id: string; accelerator: string }[],
  ): Promise<GlobalBindingResult[]> {
    if (!isTauri()) return bindings.map((b) => ({ id: b.id, ok: true, error: null }));
    try {
      return await invoke<GlobalBindingResult[]>('global_shortcuts_set', { bindings });
    } catch (error) {
      logger.warn('global shortcuts failed', error);
      return bindings.map((b) => ({ id: b.id, ok: false, error: String(error) }));
    }
  },

  /** Turns "start with Windows" on or off; returns the resulting state (`null` outside the app). */
  async setAutostart(enabled: boolean): Promise<boolean | null> {
    if (!isTauri()) return null;
    return invoke<boolean>('autostart_set', { enabled });
  },

  async getAutostart(): Promise<boolean | null> {
    if (!isTauri()) return null;
    try {
      return await invoke<boolean>('autostart_get');
    } catch (error) {
      logger.warn('autostart state unknown', error);
      return null;
    }
  },

  quickAddShow: async (): Promise<void> => {
    if (isTauri()) await invoke('quick_add_show');
  },
  quickAddHide: async (): Promise<void> => {
    if (isTauri()) await invoke('quick_add_hide');
  },
  showMainWindow: async (): Promise<void> => {
    if (isTauri()) await invoke('main_window_show');
  },

  /** Whether the main window is on screen (notifications of celebrations only when it is not). */
  async isWindowVisible(): Promise<boolean> {
    if (!isTauri()) return document.visibilityState === 'visible';
    try {
      const window = getCurrentWindow();
      return (await window.isVisible()) && !(await window.isMinimized());
    } catch {
      return true;
    }
  },
};

/** Registration results of the global hotkeys (shown in Settings → Горячие клавиши). */
export const useGlobalShortcutStatus = create<{ results: GlobalBindingResult[] }>()(() => ({
  results: [],
}));
