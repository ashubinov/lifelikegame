// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '@/domain/time';
import { currentLogicalDate } from '@/services/logicalDate';
import { renderApp, setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { getGoalService } from '../../goals/actions';
import { useSettingsStore } from '../../settings/store';
import { QuickAddBar } from './QuickAddBar';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

const input = () => screen.getByRole('combobox', { name: 'Новая задача' });
const openTasks = () => env.repos.tasks.listOpenTopLevel();

describe('QuickAddBar', () => {
  it('shows a chip for every recognised word while typing', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);

    await user.type(input(), 'Купить хлеб завтра в 18:00 1ч !3 #дом');

    const chips = within(screen.getByRole('list', { name: 'Распознано в тексте' }));
    expect(chips.getByText('Завтра')).toBeInTheDocument();
    expect(chips.getByText('18:00')).toBeInTheDocument();
    expect(chips.getByText('1 ч')).toBeInTheDocument();
    expect(chips.getByText('Средняя')).toBeInTheDocument();
    expect(chips.getByText('#дом')).toBeInTheDocument();
  });

  it('creates the task on Enter with the parsed fields and clears the bar', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);

    await user.type(input(), 'Купить хлеб завтра в 18:00 1ч !3 #дом{Enter}');

    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    const [task] = await openTasks();
    expect(task).toMatchObject({
      title: 'Купить хлеб',
      difficulty: 'medium',
      scheduledDate: addDays(currentLogicalDate(), 1),
      scheduledTime: '18:00',
      durationMinutes: 60,
      estimateMinutes: 60,
      tags: ['дом'],
    });
    expect(input()).toHaveValue('');
  });

  it('Shift+Enter creates the task and keeps the recognised words for the next one', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);

    await user.type(input(), 'Первая завтра !3');
    await user.keyboard('{Shift>}{Enter}{/Shift}');

    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect(input()).toHaveValue('завтра !3 ');
    // Typing a new title reuses the same chips.
    await user.type(input(), 'Вторая{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(2);
    });
    const second = (await openTasks()).find((task) => task.title === 'Вторая');
    expect(second).toMatchObject({
      difficulty: 'medium',
      scheduledDate: addDays(currentLogicalDate(), 1),
    });
  });

  it('Escape clears the text', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'что-то завтра');
    await user.keyboard('{Escape}');
    expect(input()).toHaveValue('');
  });

  it('dismissing a chip leaves its word in the title', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'Встреча в пятницу{Enter}'.replace('{Enter}', ''));
    await user.click(screen.getByRole('button', { name: /Не распознавать «в пятницу»/ }));
    await user.keyboard('{Enter}');

    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]?.title).toBe('Встреча в пятницу');
  });

  it('does not create a task from a date alone', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'завтра{Enter}');
    expect(await openTasks()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Добавить' })).not.toBeInTheDocument();
  });

  it('gives an undated task today by default, or no date when the setting says so', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'Просто задача{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]?.scheduledDate).toBe(currentLogicalDate());

    useSettingsStore.getState().patch({ 'tasks.quick_add_default_date': 'none' });
    await user.type(input(), 'Без даты{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(2);
    });
    const undated = (await openTasks()).find((task) => task.title === 'Без даты');
    expect(undated?.scheduledDate).toBeNull();
  });

  it('a time without a date means today', async () => {
    const user = userEvent.setup();
    useSettingsStore.getState().patch({ 'tasks.quick_add_default_date': 'none' });
    renderApp(<QuickAddBar dateRule="setting" />, env);
    await user.type(input(), 'Созвон в 15:30{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]).toMatchObject({
      scheduledDate: currentLogicalDate(),
      scheduledTime: '15:30',
    });
  });

  it('keeps @goal and ^skill in the title until goals and skills exist', async () => {
    const user = userEvent.setup();
    renderApp(<QuickAddBar dateRule="none" />, env);
    await user.type(input(), 'Глава 3 @Rust ^Ownership #чтение{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]).toMatchObject({
      title: 'Глава 3 @Rust ^Ownership',
      tags: ['чтение'],
      scheduledDate: null,
    });
  });
});

describe('QuickAddBar and goals (@goal)', () => {
  const goalsList = () => env.repos.goals.listLive();

  it('suggests matching active goals after @ and completes the pick with Enter', async () => {
    const user = userEvent.setup();
    const english = await getGoalService().createGoal({ title: 'Выучить английский' });
    await getGoalService().createGoal({ title: 'Пробежать марафон' });
    const finished = await getGoalService().createGoal({ title: 'Английский прошлого года' });
    await getGoalService().completeGoal(finished.id);
    renderApp(<QuickAddBar dateRule="none" />, env);

    await user.type(input(), 'Глава 3 @англ');
    const list = within(await screen.findByRole('listbox', { name: 'Подходящие цели' }));
    expect(list.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Выучить английский',
    ]);

    await user.keyboard('{Enter}');
    expect(input()).toHaveValue('Глава 3 @Выучить-английский ');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    // The chip names the real goal, not the typed fragment.
    expect(
      within(screen.getByRole('list', { name: 'Распознано в тексте' })).getByText(
        '@Выучить английский',
      ),
    ).toBeInTheDocument();

    await user.keyboard('{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]).toMatchObject({ title: 'Глава 3', goalId: english.id });
  });

  it('moves through the suggestions with the arrows and picks with a click', async () => {
    const user = userEvent.setup();
    await getGoalService().createGoal({ title: 'Алгоритмы' });
    await getGoalService().createGoal({ title: 'Английский' });
    renderApp(<QuickAddBar dateRule="none" />, env);

    await user.type(input(), 'Задача @а');
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getAllByRole('option')[0]!);
    expect(input()).toHaveValue('Задача @Алгоритмы ');
  });

  it('Escape closes the suggestions first and only then clears the bar', async () => {
    const user = userEvent.setup();
    await getGoalService().createGoal({ title: 'Английский' });
    renderApp(<QuickAddBar dateRule="none" />, env);

    await user.type(input(), 'Задача @анг');
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input()).toHaveValue('Задача @анг');
    await user.keyboard('{Escape}');
    expect(input()).toHaveValue('');
  });

  it('leaves @words that name no goal in the title', async () => {
    const user = userEvent.setup();
    await getGoalService().createGoal({ title: 'Английский' });
    renderApp(<QuickAddBar dateRule="none" />, env);

    await user.type(input(), 'Написать @zzz{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]).toMatchObject({ title: 'Написать @zzz', goalId: null });
  });

  it('can still dismiss the goal chip, keeping the word in the title', async () => {
    const user = userEvent.setup();
    await getGoalService().createGoal({ title: 'Rust' });
    renderApp(<QuickAddBar dateRule="none" />, env);

    await user.type(input(), 'Глава @Rust ');
    await user.click(screen.getByRole('button', { name: /Не распознавать «@Rust»/ }));
    await user.keyboard('{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]).toMatchObject({ title: 'Глава @Rust', goalId: null });
  });

  it('pins every task to the goal of the goal page’s bar and ignores @words there', async () => {
    const user = userEvent.setup();
    const goal = await getGoalService().createGoal({ title: 'Rust' });
    await getGoalService().createGoal({ title: 'Английский' });
    renderApp(<QuickAddBar dateRule="none" goalId={goal.id} />, env);

    expect(await screen.findByText('Новые задачи попадут в цель «Rust»')).toBeInTheDocument();
    await user.type(input(), 'Книга @англ');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    await waitFor(async () => {
      expect(await openTasks()).toHaveLength(1);
    });
    expect((await openTasks())[0]).toMatchObject({ title: 'Книга @англ', goalId: goal.id });
    expect(await goalsList()).toHaveLength(2);
  });
});
