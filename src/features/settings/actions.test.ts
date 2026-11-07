import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepositories, setRepositories } from '@/db/instance';
import { defaultSettings } from '@/domain/settings/schema';
import { bus } from '@/services/bus';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { resetSetting, setSetting, setSettings } from './actions';
import { useSettingsStore } from './store';

let t: TestDb;

const value = (key: string) =>
  t.raw.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    { value: string } | undefined;

beforeEach(async () => {
  t = createTestDb();
  const repos = createRepositories(t.db, new FakeClock('2026-11-07T10:00:00Z'));
  setRepositories(repos);
  useSettingsStore.getState().hydrate((await repos.settings.load()).settings);
});

afterEach(() => {
  setRepositories(undefined);
  bus.clear();
  useSettingsStore.getState().hydrate(defaultSettings());
});

describe('setSetting', () => {
  it('updates the store, persists, and announces the change', async () => {
    const seen = vi.fn();
    bus.on('settings.changed', seen);

    await setSetting('appearance.theme_id', 'paper');

    expect(useSettingsStore.getState().settings['appearance.theme_id']).toBe('paper');
    expect(value('appearance.theme_id')).toEqual({ value: '"paper"' });
    expect(seen).toHaveBeenCalledExactlyOnceWith({
      type: 'settings.changed',
      key: 'appearance.theme_id',
    });
  });

  it('updates the store before the write finishes (optimistic UI)', async () => {
    const promise = setSetting('general.language', 'en');
    expect(useSettingsStore.getState().settings['general.language']).toBe('en');
    await promise;
  });

  it('survives a restart: a fresh load returns the saved value', async () => {
    await setSetting('general.day_start_hour', 6);
    const reloaded = await createRepositories(t.db, new FakeClock()).settings.load();
    expect(reloaded.settings['general.day_start_hour']).toBe(6);
  });

  it('rejects an invalid value without changing store, database or bus', async () => {
    const seen = vi.fn();
    bus.on('settings.changed', seen);

    // @ts-expect-error deliberately invalid
    await expect(setSetting('appearance.mode', 'sepia')).rejects.toThrow(/appearance\.mode/);

    expect(useSettingsStore.getState().settings['appearance.mode']).toBe('dark');
    expect(value('appearance.mode')).toBeUndefined();
    expect(seen).not.toHaveBeenCalled();
  });

  it('rolls the store back and stays silent when persisting fails', async () => {
    t.raw.exec(`CREATE TRIGGER no_theme BEFORE INSERT ON settings
      WHEN NEW.key = 'appearance.theme_id' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    const seen = vi.fn();
    bus.on('settings.changed', seen);

    await expect(setSetting('appearance.theme_id', 'paper')).rejects.toThrow(/disk full/);

    expect(useSettingsStore.getState().settings['appearance.theme_id']).toBe('graphite');
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('setSettings', () => {
  it('writes several keys atomically and emits one event per key', async () => {
    const keys: string[] = [];
    bus.on('settings.changed', (e) => keys.push(e.key));

    await setSettings({ 'appearance.theme_id': 'paper', 'appearance.mode': 'light' });

    const { settings } = useSettingsStore.getState();
    expect(settings['appearance.theme_id']).toBe('paper');
    expect(settings['appearance.mode']).toBe('light');
    expect(keys.sort()).toEqual(['appearance.mode', 'appearance.theme_id']);
  });

  it('is all-or-nothing when one value is invalid', async () => {
    await expect(
      setSettings({ 'appearance.theme_id': 'paper', 'general.day_start_hour': 99 }),
    ).rejects.toThrow();
    expect(useSettingsStore.getState().settings['appearance.theme_id']).toBe('graphite');
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });

  it('rolls every key back when the transaction fails part-way', async () => {
    t.raw.exec(`CREATE TRIGGER fail_mode BEFORE INSERT ON settings
      WHEN NEW.key = 'appearance.mode' BEGIN SELECT RAISE(ABORT, 'boom'); END`);

    await expect(
      setSettings({ 'appearance.theme_id': 'paper', 'appearance.mode': 'light' }),
    ).rejects.toThrow(/boom/);

    const { settings } = useSettingsStore.getState();
    expect(settings['appearance.theme_id']).toBe('graphite');
    expect(settings['appearance.mode']).toBe('dark');
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });

  it('ignores an empty patch', async () => {
    const seen = vi.fn();
    bus.on('settings.changed', seen);
    await setSettings({});
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('resetSetting', () => {
  it('restores the default in the store and removes the stored override', async () => {
    await setSetting('general.language', 'en');
    await resetSetting('general.language');
    expect(useSettingsStore.getState().settings['general.language']).toBe('ru');
    expect(value('general.language')).toBeUndefined();
  });

  it('announces the change', async () => {
    const seen = vi.fn();
    bus.on('settings.changed', seen);
    await resetSetting('general.language');
    expect(seen).toHaveBeenCalledWith({ type: 'settings.changed', key: 'general.language' });
  });
});
