// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSettings } from '@/features/settings/actions';
import { useSettingsStore } from '@/features/settings/store';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { getAchievementEngine, getAchievementService } from '../../achievements/actions';
import { getTaskService } from '../../tasks/actions';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfilePage } from './ProfilePage';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  await getAchievementEngine().seedBuiltins();
  await getAchievementEngine().syncLevelCosmetics({ silent: true });
});

afterEach(() => {
  env.dispose();
});

const frameLayer = (): Element | null => document.querySelector('.avatar-frame');

describe('ProfilePage', () => {
  it('shows the header, level, lifetime stats and the empty showcase', async () => {
    await env.repos.profile.update({ displayName: 'Анна', bio: 'Учу Rust' });
    const task = await getTaskService().createTask({ title: 'Сделать' });
    await getTaskService().completeTask(task.id);
    await renderInRouter(env, <ProfilePage />);

    expect(await screen.findByRole('heading', { name: 'Анна' })).toBeInTheDocument();
    expect(screen.getByText('Учу Rust')).toBeInTheDocument();
    expect(await screen.findByText(/^Уровень \d+$/)).toBeInTheDocument();
    expect(screen.getByText(/^В игре с /)).toBeInTheDocument();
    expect(screen.getByText(/Закрепите до шести достижений/)).toBeInTheDocument();

    const stats = await screen.findByText('Задач выполнено');
    expect(stats.parentElement).toHaveTextContent('1');
    expect(screen.getByText('Достижений').parentElement).toHaveTextContent(/\d+ \/ 4\d/);
    expect(screen.getByText('Пока вы на первом уровне.')).toBeInTheDocument();
    expect(screen.getByText(/Следующая награда — на 3 уровне/)).toBeInTheDocument();
  });

  it('lists pinned achievements on the showcase', async () => {
    const made = await getAchievementService().createAchievement(
      { title: 'Пробежал марафон', rarity: 'epic' },
      { type: 'manual' },
    );
    await getAchievementService().markAchieved(made.id);
    await getAchievementService().toggleShowcase(made.id);
    await renderInRouter(env, <ProfilePage />);
    expect(await screen.findByText('Пробежал марафон')).toBeInTheDocument();
    expect(screen.getByText('1 из 6')).toBeInTheDocument();
  });

  it('locked cosmetics show their unlock condition and cannot be equipped', async () => {
    await renderInRouter(env, <ProfilePage />);
    const gradient = await screen.findByRole('button', { name: /Градиентное кольцо, Закрыто/ });
    expect(gradient).toBeDisabled();
    expect(gradient).toHaveTextContent('Откроется на 20 уровне');
    const gold = screen.getByRole('button', { name: /Золотое кольцо, Закрыто/ });
    expect(gold).toHaveTextContent('Откроется за достижение «Эпическое свершение»');
  });

  it('equipping a frame updates the avatar everywhere at once', async () => {
    const user = userEvent.setup();
    await env.repos.xp.insert({ amount: 600, reason: 'manual', logicalDate: '2026-11-07' });
    await env.repos.xp.recordLevelUp(5, 600);
    await getAchievementEngine().syncLevelCosmetics({ silent: true });
    await renderInRouter(
      env,
      <>
        <ProfilePage />
        <ProfileAvatar size={32} className="sidebar-copy" />
      </>,
    );
    await waitFor(() => {
      expect(frameLayer()).toHaveAttribute('data-frame', 'frame.thin');
    });

    await user.click(await screen.findByRole('button', { name: 'Двойное кольцо' }));
    await waitFor(() => {
      // The header avatar (first in the page) and the sidebar-style copy both follow at once.
      expect(frameLayer()).toHaveAttribute('data-frame', 'frame.double');
      expect(document.querySelector('.sidebar-copy .avatar-frame')).toHaveAttribute(
        'data-frame',
        'frame.double',
      );
    });
    expect((await env.repos.profile.get()).avatarFrameId).toBe('frame.double');

    await user.click(screen.getByRole('button', { name: 'Без рамки' }));
    await waitFor(() => {
      // The previews in the cosmetics panel still draw their frames; the avatars do not.
      expect(document.querySelector('.sidebar-copy .avatar-frame')).toBeNull();
    });
  });

  it('titles come from the unlocked ones only, and picking one saves it', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <ProfilePage />);
    const select = await screen.findByRole('combobox', { name: 'Титулы' });
    await waitFor(() => {
      const options = within(select)
        .getAllByRole('option')
        .map((option) => option.textContent);
      expect(options).toEqual(['Без титула', 'Новичок']);
    });

    await user.selectOptions(select, '');
    await waitFor(async () => {
      expect((await env.repos.profile.get()).titleId).toBeNull();
    });
  });

  it('"unlock all cosmetics" opens locked ones for equipping', async () => {
    const user = userEvent.setup();
    await setSettings({ 'gamification.unlock_all_cosmetics': true });
    expect(useSettingsStore.getState().settings['gamification.unlock_all_cosmetics']).toBe(true);
    await renderInRouter(env, <ProfilePage />);
    const aurora = await screen.findByRole('button', { name: 'Северное сияние' });
    expect(aurora).toBeEnabled();
    await user.click(aurora);
    await waitFor(async () => {
      expect((await env.repos.profile.get()).avatarFrameId).toBe('frame.aurora');
    });
  });

  it('themes and backgrounds tabs state their level, and equipping a theme changes the setting', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <ProfilePage />);
    await user.click(await screen.findByRole('tab', { name: 'Темы' }));
    const midnight = await screen.findByRole('button', { name: /Полночь, Закрыто/ });
    expect(midnight).toHaveTextContent('Откроется на 3 уровне');
    await user.click(screen.getByRole('button', { name: 'Дневной свет' }));
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['appearance.theme_id']).toBe('daylight');
    });

    await user.click(screen.getByRole('tab', { name: 'Фоны' }));
    expect(await screen.findByRole('button', { name: /Сумерки, Закрыто/ })).toHaveTextContent(
      'Откроется на 3 уровне',
    );
    expect(screen.getByRole('button', { name: 'Однотонный' })).toBeEnabled();
  });
});
