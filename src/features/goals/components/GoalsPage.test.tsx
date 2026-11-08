// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '@/domain/time';
import { currentLogicalDate } from '@/services/logicalDate';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderGoalRoutes } from '@tests/utils/renderRoutes';
import { useSettingsStore } from '../../settings/store';
import { getGoalService } from '../actions';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

async function seedGoals(): Promise<void> {
  const [health, career] = await env.repos.areas.list();
  const goals = getGoalService();
  await goals.createGoal({ title: 'Пробежать полумарафон', areaId: health?.id, priority: 3 });
  await goals.createGoal({
    title: 'Выучить Rust',
    areaId: career?.id,
    targetDate: addDays(currentLogicalDate(), 60),
  });
  const paused = await goals.createGoal({ title: 'Накопить подушку' });
  await goals.setStatus(paused.id, 'paused');
}

describe('GoalsPage', () => {
  it('invites to create the first goal when there are none', async () => {
    await renderGoalRoutes(env, '/goals');
    expect(await screen.findByText('Пока нет ни одной цели')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Новая цель' }).length).toBeGreaterThan(0);
  });

  it('lists goals grouped by area, with sub-goals nested and the AI button disabled for now', async () => {
    await seedGoals();
    const parent = (await env.repos.goals.listLive()).find((g) => g.title === 'Выучить Rust');
    await getGoalService().createGoal({ title: 'Прочитать Rust Book', parentGoalId: parent?.id });
    await renderGoalRoutes(env, '/goals');

    expect(await screen.findByRole('link', { name: 'Выучить Rust' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Здоровье' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Карьера' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Без сферы' })).toBeInTheDocument();

    const career = within(screen.getByRole('region', { name: 'Карьера' }));
    expect(career.getByRole('link', { name: 'Прочитать Rust Book' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Новая цель с ИИ' })).toBeDisabled();
  });

  it('shows a card per goal on the board, in Active / Paused / Completed columns', async () => {
    const user = userEvent.setup();
    await seedGoals();
    const done = await getGoalService().createGoal({ title: 'Готово' });
    await getGoalService().completeGoal(done.id);
    await renderGoalRoutes(env, '/goals');
    await screen.findByRole('link', { name: 'Выучить Rust' });

    await user.click(screen.getByRole('radio', { name: 'Доска' }));

    const active = within(await screen.findByRole('region', { name: 'Активные' }));
    expect(active.getByRole('link', { name: 'Выучить Rust' })).toBeInTheDocument();
    const paused = within(screen.getByRole('region', { name: 'На паузе' }));
    expect(paused.getByRole('link', { name: 'Накопить подушку' })).toBeInTheDocument();
    const completed = within(screen.getByRole('region', { name: 'Выполненные' }));
    expect(completed.getByRole('link', { name: 'Готово' })).toBeInTheDocument();
    // The view choice is remembered as a setting.
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['goals.view']).toBe('board');
    });
  });

  it('draws bars on the timeline for goals with a deadline and lists the rest below', async () => {
    const user = userEvent.setup();
    await seedGoals();
    await renderGoalRoutes(env, '/goals');
    await screen.findByRole('link', { name: 'Выучить Rust' });

    await user.click(screen.getByRole('radio', { name: 'Лента времени' }));

    const timeline = await screen.findByRole('region', { name: 'Лента времени целей' });
    expect(within(timeline).getByRole('link', { name: 'Выучить Rust' })).toBeInTheDocument();
    expect(within(timeline).getByTestId('timeline-today')).toBeInTheDocument();
    const undated = within(screen.getByRole('region', { name: 'Без срока' }));
    expect(undated.getByRole('link', { name: 'Накопить подушку' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Кварталы' }));
    expect(screen.getByRole('radio', { name: 'Кварталы' })).toBeChecked();
  });

  it('filters by name and by status, and says so when nothing matches', async () => {
    const user = userEvent.setup();
    await seedGoals();
    await renderGoalRoutes(env, '/goals');
    await screen.findByRole('link', { name: 'Выучить Rust' });

    await user.type(screen.getByRole('searchbox', { name: 'Поиск по названию' }), 'ЕЛКА');
    expect(screen.getByText('Ничего не найдено')).toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Поиск по названию' }));
    await user.type(screen.getByRole('searchbox', { name: 'Поиск по названию' }), 'подушк');
    expect(screen.getByRole('link', { name: 'Накопить подушку' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Выучить Rust' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(screen.getByRole('link', { name: 'Выучить Rust' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Статус' }), 'paused');
    expect(screen.queryByRole('link', { name: 'Выучить Rust' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Накопить подушку' })).toBeInTheDocument();
  });

  it('creates a goal from the dialog and opens its page', async () => {
    const user = userEvent.setup();
    await renderGoalRoutes(env, '/goals');
    await screen.findByText('Пока нет ни одной цели');

    await user.click(screen.getAllByRole('button', { name: 'Новая цель' })[0]!);
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByRole('textbox', { name: 'Название' }), 'Выучить английский');
    await user.click(dialog.getByRole('radio', { name: 'Большая' }));
    await user.click(dialog.getByRole('button', { name: 'Создать' }));

    await waitFor(async () => {
      expect(await env.repos.goals.listLive()).toHaveLength(1);
    });
    const [goal] = await env.repos.goals.listLive();
    expect(goal).toMatchObject({ title: 'Выучить английский', size: 'large' });
    expect(await screen.findByRole('textbox', { name: 'Название цели' })).toHaveValue(
      'Выучить английский',
    );
  });

  it('shows the reward of the chosen size in the dialog', async () => {
    const user = userEvent.setup();
    await renderGoalRoutes(env, '/goals');
    await screen.findByText('Пока нет ни одной цели');
    await user.click(screen.getAllByRole('button', { name: 'Новая цель' })[0]!);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Награда за завершение цели: 250 XP')).toBeInTheDocument();
    await user.click(dialog.getByRole('radio', { name: 'Эпическая' }));
    expect(dialog.getByText('Награда за завершение цели: 1000 XP')).toBeInTheDocument();
  });

  it('lets the user manage life areas: add, rename and delete (goals are kept)', async () => {
    const user = userEvent.setup();
    const [health] = await env.repos.areas.list();
    await getGoalService().createGoal({ title: 'Спать 8 часов', areaId: health?.id });
    await renderGoalRoutes(env, '/goals');
    await screen.findByRole('link', { name: 'Спать 8 часов' });

    await user.click(screen.getByRole('button', { name: 'Сферы жизни' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getAllByRole('textbox', { name: 'Название сферы' })).toHaveLength(6);

    await user.type(dialog.getByRole('textbox', { name: 'Название новой сферы' }), 'Путешествия');
    await user.click(dialog.getByRole('button', { name: 'Добавить' }));
    await waitFor(async () => {
      expect((await env.repos.areas.list()).map((a) => a.name)).toContain('Путешествия');
    });

    const first = dialog.getAllByRole('textbox', { name: 'Название сферы' })[0]!;
    await user.clear(first);
    await user.type(first, 'Тело{Enter}');
    await waitFor(async () => {
      expect((await env.repos.areas.get(health?.id ?? ''))?.name).toBe('Тело');
    });

    await user.click(dialog.getAllByRole('button', { name: 'Удалить сферу' })[0]!);
    await user.click(dialog.getByRole('button', { name: 'Удалить' }));
    await waitFor(async () => {
      expect(await env.repos.areas.get(health?.id ?? '')).toBeUndefined();
    });
    expect((await env.repos.goals.listLive()).map((g) => g.title)).toEqual(['Спать 8 часов']);
  });
});
