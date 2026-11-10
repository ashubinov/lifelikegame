// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/features/settings/store';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { useOnboardingUi } from '../onboardingStore';
import { OnboardingWizard } from './OnboardingWizard';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  useOnboardingUi.setState({ forced: false });
});

afterEach(() => {
  env.dispose();
});

describe('OnboardingWizard', () => {
  it('stays away once onboarding is completed', async () => {
    await env.repos.profile.update({ onboardingCompleted: true });
    await renderInRouter(env, <OnboardingWizard />);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('can be completed with the keyboard alone', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <OnboardingWizard />);
    expect(
      await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Шаг 1 из 7' })).toBeInTheDocument();

    // 1 welcome → 2 you: type a name
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Как вас зовут?' });
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Имя' })).toHaveFocus();
    });
    await user.keyboard('Анна{Enter}');

    // 3 look → 4 vault → 5 AI → 6 goal
    await screen.findByRole('heading', { name: 'Внешний вид' });
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Заметки и Obsidian' });
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'ИИ-помощник' });
    // The step offers free services with a key field; skipping stays one Enter away.
    expect(screen.getByLabelText('Ключ API')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Первая цель' });
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Цель' })).toHaveFocus();
    });
    // Enter with text creates the goal; a second Enter moves on.
    await user.keyboard('Выучить английский{Enter}');
    await waitFor(async () => {
      expect((await env.repos.goals.listLive()).map((goal) => goal.title)).toEqual([
        'Выучить английский',
      ]);
    });
    await user.keyboard('{Enter}');

    // 7 done
    await screen.findByRole('heading', { name: 'Всё готово' });
    expect(screen.getByText('Ctrl+Shift+Space')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(async () => {
      const profile = await env.repos.profile.get();
      expect(profile.onboardingCompleted).toBe(true);
      expect(profile.displayName).toBe('Анна');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Esc means "Skip setup": it completes onboarding and keeps what was entered', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <OnboardingWizard />);
    await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' });
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Как вас зовут?' });
    await user.keyboard('Борис');
    await user.keyboard('{Escape}');
    await waitFor(async () => {
      expect((await env.repos.profile.get()).onboardingCompleted).toBe(true);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The name was never submitted, so nothing half-saved remains.
    expect((await env.repos.profile.get()).displayName).toBe('');
  });

  it('the look step applies the choices live', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <OnboardingWizard />);
    await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' });
    await user.keyboard('{Enter}{Enter}');
    await screen.findByRole('heading', { name: 'Внешний вид' });

    await user.click(screen.getByRole('radio', { name: '#22D3EE' }));
    await user.click(screen.getByRole('radio', { name: 'Компактно' }));
    await user.click(screen.getByRole('radio', { name: /Дневной свет/ }));
    await waitFor(() => {
      const settings = useSettingsStore.getState().settings;
      expect(settings['appearance.accent_override']).toBe('#22D3EE');
      expect(settings['appearance.density']).toBe('compact');
      expect(settings['appearance.theme_id']).toBe('daylight');
    });
    // A theme that is still locked cannot be picked.
    expect(screen.getByRole('radio', { name: /Полночь/ })).toBeDisabled();
  });

  it('the vault step saves the choice and the subfolder', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <OnboardingWizard />);
    await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' });
    await user.keyboard('{Enter}{Enter}{Enter}');
    await screen.findByRole('heading', { name: 'Заметки и Obsidian' });
    await user.click(screen.getByRole('radio', { name: /Моё хранилище Obsidian/ }));
    await user.type(screen.getByRole('textbox', { name: 'Папка хранилища Obsidian' }), 'D:\\Notes');
    const folder = screen.getByRole('textbox', { name: 'Подпапка приложения' });
    await user.clear(folder);
    await user.type(folder, 'Game');
    await user.click(screen.getByRole('button', { name: 'Далее' }));
    await waitFor(() => {
      const settings = useSettingsStore.getState().settings;
      expect(settings['vault.mode']).toBe('obsidian');
      expect(settings['vault.path']).toBe('D:\\Notes');
      expect(settings['vault.app_folder']).toBe('Game');
    });
  });

  it('can be run again from settings even after it was completed', async () => {
    await env.repos.profile.update({ onboardingCompleted: true });
    await renderInRouter(env, <OnboardingWizard />);
    useOnboardingUi.getState().open();
    expect(
      await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' }),
    ).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Пропустить настройку' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('Back returns to the previous step', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <OnboardingWizard />);
    await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' });
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Как вас зовут?' });
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(
      await screen.findByRole('heading', { name: 'Добро пожаловать в LifeLikeGame' }),
    ).toBeInTheDocument();
  });
});
