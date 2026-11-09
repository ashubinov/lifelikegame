// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/services/bus';
import { useToastStore } from '@/ui/toast/toastStore';
import { ToastViewport } from '@/ui/toast/ToastViewport';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { useSettingsStore } from '../settings/store';
import { AchievementEffects } from './AchievementEffects';
import { getAchievementEngine } from './actions';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  await getAchievementEngine().seedBuiltins();
});

afterEach(() => {
  env.dispose();
});

const unlock = (key: string, xp = 10) => {
  bus.emit({
    type: 'achievement.unlocked',
    achievementId: `ach_${key}`,
    key,
    rarity: 'common',
    xp,
    cosmeticIds: [],
  });
};

async function mount() {
  return renderInRouter(
    env,
    <>
      <AchievementEffects />
      <ToastViewport />
    </>,
  );
}

describe('AchievementEffects', () => {
  it('shows one toast with the title and the XP', async () => {
    await mount();
    unlock('first_task', 10);
    expect(await screen.findByText('Достижение получено')).toBeInTheDocument();
    expect(await screen.findByText('Первый шаг · 10 XP')).toBeInTheDocument();
  });

  it('groups several unlocks that arrive together into one toast', async () => {
    await mount();
    unlock('first_task');
    unlock('tasks_10');
    unlock('xp_1000');
    expect(await screen.findByText('Получено 3 достижения')).toBeInTheDocument();
    expect(screen.queryByText('Достижение получено')).not.toBeInTheDocument();
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('stays quiet when celebrations are off', async () => {
    useSettingsStore.getState().patch({ 'appearance.celebration': 'off' });
    await mount();
    unlock('first_task');
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('stops listening when unmounted', async () => {
    const view = await mount();
    view.unmount();
    unlock('first_task');
    await new Promise((resolve) => setTimeout(resolve, 700));
    await waitFor(() => {
      expect(useToastStore.getState().toasts).toHaveLength(0);
    });
  });
});
