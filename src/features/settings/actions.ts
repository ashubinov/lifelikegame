/**
 * Settings actions (docs/features/settings.md): validate → update the in-memory store
 * (so the UI reacts instantly) → persist → announce on the bus. If persisting fails the
 * store is rolled back, so the UI never shows a value that was not saved.
 */
import { getRepos } from '@/db/instance';
import {
  assertSettingValue,
  defaultSetting,
  type SettingKey,
  type SettingValue,
  type Settings,
} from '@/domain/settings/schema';
import { getI18n } from '@/i18n';
import { bus } from '@/services/bus';
import { toast } from '@/ui/toast/toastStore';
import { useSettingsStore } from './store';

export type SettingsPatch = { [K in SettingKey]?: SettingValue<K> };

/** A failed write is rolled back in the store; this makes the rollback visible to the user. */
function announceSaveFailure(): void {
  try {
    toast.error(getI18n().t('common:settings_save_failed'));
  } catch {
    // Never let the notification hide the original error (e.g. i18n not ready yet).
  }
}

/** Builds a partial settings object from validated `[key, value]` pairs. */
function toPartial(entries: readonly (readonly [SettingKey, unknown])[]): Partial<Settings> {
  return Object.fromEntries(entries);
}

/** Changes several settings atomically. Throws (changing nothing) if any value is invalid. */
export async function setSettings(patch: SettingsPatch): Promise<void> {
  const keys = (Object.keys(patch) as SettingKey[]).filter((key) => patch[key] !== undefined);
  if (keys.length === 0) return;

  // Validate everything before touching state.
  const valid = toPartial(keys.map((key) => [key, assertSettingValue(key, patch[key])]));

  const store = useSettingsStore.getState();
  const previous = toPartial(keys.map((key) => [key, store.settings[key]]));

  store.patch(valid);
  try {
    await getRepos().settings.setMany(valid);
  } catch (error) {
    useSettingsStore.getState().patch(previous);
    announceSaveFailure();
    throw error;
  }
  for (const key of keys) bus.emit({ type: 'settings.changed', key });
}

export function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>): Promise<void> {
  return setSettings({ [key]: value });
}

/** Returns a setting to its default (and removes the stored override). */
export async function resetSetting(key: SettingKey): Promise<void> {
  const store = useSettingsStore.getState();
  const previous = toPartial([[key, store.settings[key]]]);
  store.patch(toPartial([[key, defaultSetting(key)]]));
  try {
    await getRepos().settings.reset(key);
  } catch (error) {
    useSettingsStore.getState().patch(previous);
    announceSaveFailure();
    throw error;
  }
  bus.emit({ type: 'settings.changed', key });
}
