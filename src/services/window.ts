/**
 * Thin wrapper over the native window, tray and lifecycle commands. UI code goes through
 * this module instead of calling Tauri directly, and every call is a safe no-op when the
 * app runs in a plain browser (tests, `vite` preview).
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { logger } from './logger';

const available = (): boolean => isTauri();

/** Every text of the tray menu (docs/features/notifications-tray-hotkeys.md "Tray"). */
export interface TrayLabels {
  open: string;
  quickAdd: string;
  focus: string;
  pause: string;
  pauseHour: string;
  pauseMorning: string;
  resume: string;
  quit: string;
  tooltip: string;
}

async function safely(action: string, task: () => Promise<unknown>): Promise<void> {
  if (!available()) return;
  try {
    await task();
  } catch (error) {
    logger.warn(`window: ${action} failed`, error);
  }
}

export const windowService = {
  isAvailable: available,

  minimize: () => safely('minimize', () => getCurrentWindow().minimize()),
  toggleMaximize: () => safely('toggleMaximize', () => getCurrentWindow().toggleMaximize()),
  /** Triggers the normal close flow (which may hide to tray, see `general.minimize_to_tray`). */
  close: () => safely('close', () => getCurrentWindow().close()),

  async isMaximized(): Promise<boolean> {
    if (!available()) return false;
    try {
      return await getCurrentWindow().isMaximized();
    } catch {
      return false;
    }
  },

  /** Calls `callback` when the window is resized. Returns an unsubscribe function. */
  onResized(callback: () => void): () => void {
    if (!available()) return () => undefined;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    getCurrentWindow()
      .onResized(callback)
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch((error: unknown) => {
        logger.warn('window: onResized failed', error);
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  },

  /**
   * Reveals the (initially hidden) main window once the first frame is painted. After an
   * autostart it stays in the tray unless `startMinimized` is false.
   */
  appReady: (startMinimized?: boolean) =>
    safely('appReady', () => invoke('app_ready', { startMinimized: startMinimized ?? null })),

  /** Keeps the Rust close handler in sync with `general.minimize_to_tray`. */
  setMinimizeToTray: (enabled: boolean) =>
    safely('setMinimizeToTray', () => invoke('set_minimize_to_tray', { enabled })),

  setTrayLabels: (labels: TrayLabels) =>
    safely('setTrayLabels', () => invoke('set_tray_labels', { labels })),
};
