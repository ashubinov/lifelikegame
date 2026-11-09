// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_ACHIEVEMENTS } from '@/domain/achievements/builtin';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { getTaskService } from '../../tasks/actions';
import { getAchievementEngine } from '../actions';
import { AchievementsPage } from './AchievementsPage';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  await getAchievementEngine().seedBuiltins();
});

afterEach(() => {
  env.dispose();
});

describe('AchievementsPage', () => {
  it('shows the header stats and a card for every built-in', async () => {
    await renderInRouter(env, <AchievementsPage />);
    await screen.findByText(`Открыто 0 из ${String(BUILTIN_ACHIEVEMENTS.length)}`);
    expect(screen.getByText('Выполнено 0 %')).toBeInTheDocument();
    expect(await screen.findByRole('article', { name: 'Первый шаг' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Сотня' })).toBeInTheDocument();
  });

  it('hides hidden achievements: "???", no real title, no progress', async () => {
    await renderInRouter(env, <AchievementsPage />);
    await screen.findByRole('article', { name: 'Первый шаг' });
    expect(screen.queryByText('Ранняя пташка')).not.toBeInTheDocument();
    expect(screen.queryByText('Сова')).not.toBeInTheDocument();
    const concealed = screen.getAllByRole('article', { name: '???' });
    expect(concealed).toHaveLength(3);
    for (const card of concealed) {
      expect(within(card).getByText('Скрытое достижение')).toBeInTheDocument();
      expect(within(card).queryByRole('progressbar')).not.toBeInTheDocument();
    }
  });

  it('shows progress on a started achievement and the unlock date on a finished one', async () => {
    const service = getTaskService();
    const task = await service.createTask({ title: 'Сделать' });
    await service.completeTask(task.id);
    await getAchievementEngine().evaluateAll();
    await renderInRouter(env, <AchievementsPage />);

    const first = await screen.findByRole('article', { name: 'Первый шаг' });
    await waitFor(() => {
      expect(within(first).getByText(/^Открыто /)).toBeInTheDocument();
    });
    const ten = screen.getByRole('article', { name: 'Разгон' });
    expect(within(ten).getByText('1 / 10')).toBeInTheDocument();
    expect(within(ten).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '10');
    await screen.findByText(/Открыто 1 из /);
  });

  it('splits the cards over the tabs', async () => {
    const service = getTaskService();
    const task = await service.createTask({ title: 'Сделать' });
    await service.completeTask(task.id);
    await getAchievementEngine().evaluateAll();
    const user = userEvent.setup();
    await renderInRouter(env, <AchievementsPage />);
    await screen.findByRole('article', { name: 'Первый шаг' });

    await user.click(screen.getByRole('tab', { name: 'Открытые' }));
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(1);
    });
    expect(screen.getByRole('article', { name: 'Первый шаг' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'В процессе' }));
    expect(await screen.findByRole('article', { name: 'Разгон' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Первый шаг' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Закрытые' }));
    expect(await screen.findByRole('article', { name: 'Мастер навыка' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Разгон' })).not.toBeInTheDocument();
  });

  it('filters by category and rarity, and says so when nothing matches', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <AchievementsPage />);
    await screen.findByRole('article', { name: 'Первый шаг' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Категория' }), 'streaks');
    expect(screen.getByRole('article', { name: 'Неделя без пропусков' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Первый шаг' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Редкость' }), 'common');
    expect(await screen.findByText('По этим фильтрам ничего не найдено.')).toBeInTheDocument();
  });

  it('creates a manual achievement in the editor and marks it achieved', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <AchievementsPage />);
    await screen.findByRole('article', { name: 'Первый шаг' });

    await user.click(screen.getByRole('button', { name: 'Новое достижение' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Название' }), 'Пробежал марафон');
    await user.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Тип условия' }),
      'manual',
    );
    expect(
      await within(dialog).findByText(/Вы отметите это достижение вручную/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    const card = await screen.findByRole('article', { name: 'Пробежал марафон' });
    await user.click(within(card).getByRole('button', { name: 'Отметить достигнутым' }));
    await waitFor(() => {
      expect(
        within(screen.getByRole('article', { name: 'Пробежал марафон' })).getByText(/^Открыто /),
      ).toBeInTheDocument();
    });
  });

  it('the editor previews live progress and refuses a rule with an empty pick', async () => {
    const service = getTaskService();
    for (const title of ['a', 'b']) {
      const task = await service.createTask({ title });
      await service.completeTask(task.id);
    }
    const user = userEvent.setup();
    await renderInRouter(env, <AchievementsPage />);
    await screen.findByRole('article', { name: 'Первый шаг' });
    await user.click(screen.getByRole('button', { name: 'Новое достижение' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Прогресс: 2 \/ 10/)).toBeInTheDocument();

    await user.type(within(dialog).getByRole('textbox', { name: 'Название' }), 'Навык');
    await user.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Тип условия' }),
      'skill_level',
    );
    // No skill chosen yet: the form cannot be saved.
    expect(within(dialog).getByRole('button', { name: 'Сохранить' })).toBeDisabled();
  });

  it('shows a concealed card only after it is unlocked', async () => {
    await env.repos.achievements.markUnlocked('ach_early_bird');
    await renderInRouter(env, <AchievementsPage />);
    expect(await screen.findByRole('article', { name: 'Ранняя пташка' })).toBeInTheDocument();
    expect(screen.getAllByRole('article', { name: '???' })).toHaveLength(2);
  });
});
