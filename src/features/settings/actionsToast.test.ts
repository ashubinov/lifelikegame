// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setRepositories, type Repositories } from '@/db/instance';
import { defaultSettings } from '@/domain/settings/schema';
import { initI18n } from '@/i18n';
import { useToastStore } from '@/ui/toast/toastStore';
import { setSetting } from './actions';
import { useSettingsStore } from './store';

/** Only the settings repository matters here, and it always fails. */
const failingRepos = {
  settings: {
    setMany: () => Promise.reject(new Error('disk full')),
    reset: () => Promise.reject(new Error('disk full')),
  },
} as unknown as Repositories;

beforeEach(async () => {
  await initI18n('ru');
  setRepositories(failingRepos);
  useSettingsStore.getState().hydrate(defaultSettings());
  useToastStore.getState().clear();
});

afterEach(() => {
  setRepositories(undefined);
  useToastStore.getState().clear();
});

describe('a failed settings write', () => {
  it('rolls back, rethrows, and tells the user with an error toast', async () => {
    await expect(setSetting('appearance.theme_id', 'paper')).rejects.toThrow(/disk full/);

    expect(useSettingsStore.getState().settings['appearance.theme_id']).toBe('graphite');
    const [toast] = useToastStore.getState().toasts;
    expect(toast).toMatchObject({ kind: 'error' });
    expect(toast?.title).toMatch(/Не удалось сохранить/);
  });
});
