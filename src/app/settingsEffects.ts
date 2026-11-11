/**
 * Reactions to settings changes that are not UI: the language, the tray labels and the
 * Rust-side "minimize to tray" flag. Effects subscribe to the bus; actions never call them
 * directly (docs/01-architecture.md §2).
 */
import { getI18n, setLanguage } from '@/i18n';
import { useSettingsStore } from '@/features/settings/store';
import { bus } from '@/services/bus';
import { logger } from '@/services/logger';
import { setHotkeyBindings } from '@/services/hotkeys';
import { windowService } from '@/services/window';

/** Pushes the translated tray menu text to the native side. */
export function syncTrayLabels(): Promise<void> {
  const t = getI18n().t.bind(getI18n());
  return windowService.setTrayLabels({
    open: t('shell:tray.open'),
    quickAdd: t('shell:tray.quick_add'),
    focus: t('shell:tray.focus'),
    pause: t('shell:tray.pause'),
    pauseHour: t('shell:tray.pause_hour'),
    pauseMorning: t('shell:tray.pause_morning'),
    resume: t('shell:tray.resume'),
    quit: t('shell:tray.quit'),
    tooltip: t('shell:tray.tooltip'),
  });
}

export function syncMinimizeToTray(): Promise<void> {
  return windowService.setMinimizeToTray(
    useSettingsStore.getState().settings['general.minimize_to_tray'],
  );
}

/** Applies the persisted values once at start-up, then keeps them in sync. Returns an uninstall function. */
export function installSettingsEffects(): () => void {
  setHotkeyBindings(useSettingsStore.getState().settings['hotkeys.bindings']);
  const offs = [
    bus.on('settings.changed', (event) => {
      const { settings } = useSettingsStore.getState();
      if (event.key === 'general.language') {
        setLanguage(settings['general.language'])
          .then(syncTrayLabels)
          .catch((error: unknown) => {
            logger.error('failed to switch language', error);
          });
      } else if (event.key === 'general.minimize_to_tray') {
        void syncMinimizeToTray();
      } else if (event.key === 'hotkeys.bindings') {
        setHotkeyBindings(settings['hotkeys.bindings']);
      }
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
