// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Goal } from '@/domain/goals/types';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderGoalRoutes, renderInRouter } from '@tests/utils/renderRoutes';
import { getTaskService } from '../../tasks/actions';
import { getGoalService } from '../actions';
import { useCompletionStore } from '../completionStore';
import { GoalCompletedOverlay } from './GoalCompletedOverlay';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

async function open(goal: Goal): Promise<void> {
  await renderGoalRoutes(env, `/goals/${goal.id}`);
  await screen.findByRole('textbox', { name: 'Название цели' });
}

const progressOf = (title: string) =>
  screen.getAllByRole('progressbar', { name: `Прогресс цели «${title}»` })[0];

describe('GoalDetailPage', () => {
  it('shows a friendly message for a goal that does not exist', async () => {
    await renderGoalRoutes(env, '/goals/nope');
    expect(await screen.findByText('Цель не найдена')).toBeInTheDocument();
  });

  it('renames the goal inline and edits the "why" callout', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Старое имя' });
    await open(goal);

    const title = screen.getByRole('textbox', { name: 'Название цели' });
    await user.clear(title);
    await user.type(title, 'Новое имя{Enter}');
    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.title).toBe('Новое имя');
    });

    const why = screen.getByRole('textbox', { name: 'Зачем' });
    await user.type(why, 'Хочу перемен');
    await user.tab();
    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.why).toBe('Хочу перемен');
    });
  });

  it('switches tabs with the mouse and the arrow keys; later milestones say what is coming', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Цель' });
    await open(goal);

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Обзор',
      'Этапы',
      'Задачи',
      'Навыки',
      'Привычки',
      'Заметки',
      'Статистика',
      'ИИ',
    ]);
    expect(screen.getByRole('tab', { name: 'Обзор' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: 'Навыки' }));
    expect(screen.getByText('Навыки цели')).toBeInTheDocument();

    screen.getByRole('tab', { name: 'Навыки' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Привычки' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Обзор' })).toHaveAttribute('aria-selected', 'true');
  });

  it('adds milestones, completes one for XP, and takes it back', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Цель', size: 'small' });
    await open(goal);
    await user.click(screen.getByRole('tab', { name: 'Этапы' }));

    const input = screen.getByRole('textbox', { name: 'Новый этап' });
    await user.type(input, 'Первый этап{Enter}');
    await user.type(input, 'Второй этап{Enter}');
    expect(await screen.findByText('Первый этап')).toBeInTheDocument();
    expect(await screen.findByText('Второй этап')).toBeInTheDocument();
    expect(screen.getAllByText('+50 XP')).toHaveLength(2);

    await user.click(
      screen.getByRole('checkbox', { name: 'Отметить этап «Первый этап» выполненным' }),
    );
    await waitFor(async () => {
      expect(await env.repos.xp.totalProfileXp()).toBe(50);
    });
    expect(await screen.findByText('Выполнено этапов: 1 из 2')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Вернуть этап «Первый этап» в работу' }));
    await waitFor(async () => {
      expect(await env.repos.xp.totalProfileXp()).toBe(0);
    });
  });

  it('edits a milestone’s due date and reward in the dialog', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Цель' });
    const milestone = await getGoalService().createMilestone(goal.id, { title: 'Этап' });
    await open(goal);
    await user.click(screen.getByRole('tab', { name: 'Этапы' }));

    await user.click(await screen.findByRole('button', { name: 'Этап' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByRole('textbox', { name: 'Награда, XP' }), '30');
    await user.click(dialog.getByRole('button', { name: 'Сохранить' }));

    await waitFor(async () => {
      expect((await env.repos.goals.getMilestone(milestone.id))?.xpReward).toBe(30);
    });
    expect(await screen.findByText('+30 XP')).toBeInTheDocument();
  });

  it('adds a task to the goal from the Tasks tab, grouped under the milestone', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Цель' });
    const milestone = await getGoalService().createMilestone(goal.id, { title: 'Первый этап' });
    await getTaskService().createTask({
      title: 'Задача этапа',
      goalId: goal.id,
      milestoneId: milestone.id,
    });
    await open(goal);
    await user.click(screen.getByRole('tab', { name: 'Задачи' }));

    expect(screen.getByText('Новые задачи попадут в цель «Цель»')).toBeInTheDocument();
    const group = within(await screen.findByRole('region', { name: 'Первый этап' }));
    expect(group.getByText('Задача этапа')).toBeInTheDocument();

    await user.type(
      screen.getByRole('combobox', { name: 'Новая задача' }),
      'Свободная задача{Enter}',
    );
    expect(await screen.findByText('Свободная задача')).toBeInTheDocument();
    const loose = await env.repos.tasks.listForGoal(goal.id);
    expect(loose.find((task) => task.title === 'Свободная задача')).toMatchObject({
      goalId: goal.id,
      milestoneId: null,
    });
    expect(screen.getByRole('region', { name: 'Без этапа' })).toBeInTheDocument();
  });

  it('completes the goal, gives the XP and offers a retrospective', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({
      title: 'Цель',
      progressMode: 'manual',
      manualProgress: 1,
    });
    await open(goal);

    expect(screen.getByText(/Прогресс достиг 100 %/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Завершить цель' })[0]!);

    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.status).toBe('completed');
    });
    expect(await env.repos.xp.totalProfileXp()).toBe(250);
    expect(await screen.findByRole('button', { name: 'Вернуть в работу' })).toBeInTheDocument();
    expect(screen.queryByText(/Прогресс достиг 100 %/)).not.toBeInTheDocument();
    expect(progressOf('Цель')).toHaveAttribute('aria-valuenow', '100');
  });

  it('measures a decreasing metric and logs values', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({
      title: 'Вес',
      progressMode: 'metric',
      metricUnit: 'кг',
      metricStart: 90,
      metricTarget: 80,
    });
    await open(goal);

    expect(screen.getByText(/Целевое значение меньше начального/)).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Новое значение' }), '85');
    await user.click(screen.getByRole('button', { name: 'Записать' }));

    await waitFor(() => {
      expect(progressOf('Вес')).toHaveAttribute('aria-valuenow', '50');
    });
    expect((await env.repos.goals.get(goal.id))?.metricCurrent).toBe(85);
    expect(screen.getByRole('list', { name: 'История значений' })).toBeInTheDocument();
  });

  it('switches the progress mode', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Цель' });
    await open(goal);

    expect(screen.getByText(/К цели ещё не привязаны задачи/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'По этапам' }));
    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.progressMode).toBe('milestones');
    });
    expect(await screen.findByText(/Добавьте этапы на вкладке/)).toBeInTheDocument();
  });

  it('creates a sub-goal and navigates through the breadcrumb', async () => {
    const user = userEvent.setup();
    const parent = await getGoalService().createGoal({ title: 'Родитель' });
    const child = await getGoalService().createGoal({ title: 'Ребёнок', parentGoalId: parent.id });
    await open(child);

    const crumbs = within(screen.getByRole('navigation', { name: 'Путь к цели' }));
    await user.click(crumbs.getByRole('link', { name: 'Родитель' }));
    expect(await screen.findByRole('textbox', { name: 'Название цели' })).toHaveValue('Родитель');
    // The sub-goal is listed on the parent's overview.
    expect(screen.getByRole('link', { name: 'Ребёнок' })).toBeInTheDocument();
  });
});

describe('the goal-completed overlay', () => {
  it('shows the summary and saves the retrospective into the goal', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({
      title: 'Большая цель',
      description: 'О цели',
    });
    await getGoalService().completeGoal(goal.id);
    await renderInRouter(env, <GoalCompletedOverlay />);

    act(() => {
      useCompletionStore.getState().push({
        goalId: goal.id,
        title: 'Большая цель',
        daysTaken: 12,
        tasksDone: 7,
        xp: 250,
      });
    });

    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Большая цель')).toBeInTheDocument();
    expect(dialog.getByText('12')).toBeInTheDocument();
    expect(dialog.getByText('дней')).toBeInTheDocument();
    expect(dialog.getByText('+250')).toBeInTheDocument();

    await user.type(dialog.getByRole('textbox'), 'Получилось благодаря плану');
    await user.click(dialog.getByRole('button', { name: 'Сохранить' }));

    await waitFor(async () => {
      expect((await env.repos.goals.get(goal.id))?.description).toBe(
        'О цели\n\n## Ретроспектива\n\nПолучилось благодаря плану',
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
