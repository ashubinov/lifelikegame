import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRepositories, setRepositories } from '@/db/instance';
import { defaultSettings } from '@/domain/settings/schema';
import { bus } from '@/services/bus';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { setSetting } from './actions';
import { useSettingsStore } from './store';
import { chooseTheme } from './themeActions';

let t: TestDb;

const state = () => useSettingsStore.getState().settings;
const stored = (key: string) =>
  (
    t.raw.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined
  )?.value;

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

describe('chooseTheme', () => {
  it('stores the theme and keeps the mode when it already matches', async () => {
    await chooseTheme('ember'); // dark theme, mode is dark
    expect(state()['appearance.theme_id']).toBe('ember');
    expect(state()['appearance.mode']).toBe('dark');
  });

  it('switches the mode to light when a light theme is chosen, and persists both together', async () => {
    await chooseTheme('paper');
    expect(state()['appearance.theme_id']).toBe('paper');
    expect(state()['appearance.mode']).toBe('light');
    expect(stored('appearance.theme_id')).toBe('"paper"');
    expect(stored('appearance.mode')).toBe('"light"');
  });

  it('switches back to dark when a dark theme is chosen after a light one', async () => {
    await chooseTheme('paper');
    await chooseTheme('midnight');
    expect(state()['appearance.theme_id']).toBe('midnight');
    expect(state()['appearance.mode']).toBe('dark');
  });

  it('leaves the "system" mode alone', async () => {
    await setSetting('appearance.mode', 'system');
    await chooseTheme('paper');
    expect(state()['appearance.theme_id']).toBe('paper');
    expect(state()['appearance.mode']).toBe('system');
  });

  it('rejects an unknown theme without touching anything', async () => {
    await expect(chooseTheme('nope')).rejects.toThrow(/Unknown theme/);
    expect(state()['appearance.theme_id']).toBe('graphite');
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });
});
