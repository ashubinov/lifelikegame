// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentLogicalDate } from '@/services/logicalDate';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { getHabitService } from '../../habits/actions';
import { useSettingsStore } from '../../settings/store';
import { getTaskService } from '../../tasks/actions';
import { useCalendarUi } from '../store';
import { CalendarPage } from './CalendarPage';

// jsdom has no layout engine; FullCalendar only needs these to exist.
class ResizeObserverStub {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

const today = (): string => currentLogicalDate();

async function seed(): Promise<void> {
  const tasks = getTaskService();
  await tasks.createTask({
    title: 'Созвон с командой',
    scheduledDate: today(),
    scheduledTime: '10:00',
    durationMinutes: 45,
  });
  await tasks.createTask({ title: 'Уборка', scheduledDate: today() });
  await tasks.createTask({ title: 'Когда-нибудь', scheduledDate: null });
}

describe('CalendarPage', () => {
  it('shows scheduled tasks on the week grid and undated ones in the side list', async () => {
    await seed();
    await renderInRouter(env, <CalendarPage />);

    expect(await screen.findByText('Созвон с командой')).toBeInTheDocument();
    expect(screen.getByText('Уборка')).toBeInTheDocument();

    const side = within(screen.getByRole('complementary', { name: 'Без даты' }));
    expect(side.getByText('Когда-нибудь')).toBeInTheDocument();
    expect(side.queryByText('Уборка')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Сегодня' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Неделя' })).toBeChecked();
  });

  it('switches between week, day, month and agenda, remembering the choice', async () => {
    const user = userEvent.setup();
    await seed();
    await renderInRouter(env, <CalendarPage />);
    await screen.findByText('Созвон с командой');

    await user.click(screen.getByRole('radio', { name: 'Месяц' }));
    expect(await screen.findByText('Уборка')).toBeInTheDocument();
    // The unscheduled list belongs to the time grids only.
    expect(screen.queryByRole('complementary', { name: 'Без даты' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Повестка' }));
    expect(await screen.findByText('Ближайшие 30 дней')).toBeInTheDocument();
    expect(await screen.findByText('Созвон с командой')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'День' }));
    expect(await screen.findByRole('complementary', { name: 'Без даты' })).toBeInTheDocument();
    // The day view shows it on the grid and in the "planned, no time yet" list beside it.
    await waitFor(() => {
      expect(screen.getAllByText('Уборка').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('completing a task from its event gives XP', async () => {
    const user = userEvent.setup();
    await seed();
    await renderInRouter(env, <CalendarPage />);
    await screen.findByText('Уборка');
    await user.click(screen.getByRole('checkbox', { name: 'Выполнить «Уборка»' }));
    await waitFor(async () => {
      expect(await env.repos.xp.totalProfileXp()).toBeGreaterThan(0);
    });
    expect(
      await screen.findByRole('checkbox', { name: 'Вернуть «Уборка» в работу' }),
    ).toBeChecked();
  });

  it('shows deadlines as flags and the habit overlay only when switched on', async () => {
    const user = userEvent.setup();
    await getTaskService().createTask({ title: 'Сдать отчёт', dueDate: today() });
    await getHabitService().createHabit({ title: 'Зарядка', startDate: today() });
    await renderInRouter(env, <CalendarPage />);

    // The task has no planned day, so it waits in the side list — and its deadline is a flag.
    await waitFor(() => {
      expect(document.querySelector('.cal-event--deadline')).not.toBeNull();
    });
    expect(screen.queryByText('Зарядка')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Привычки' }));
    expect((await screen.findAllByText('Зарядка')).length).toBeGreaterThan(0);
  });

  it('a click on an empty slot creates a task there', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <CalendarPage />);
    await screen.findByRole('button', { name: 'Сегодня' });

    act(() => {
      useCalendarUi.getState().openQuickAdd({ date: today(), time: '14:00' });
    });
    await user.type(await screen.findByLabelText('Название задачи'), 'Встреча !3');
    await user.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(async () => {
      const [task] = await env.repos.tasks.listOpenTopLevel();
      expect(task).toMatchObject({
        title: 'Встреча',
        scheduledDate: today(),
        scheduledTime: '14:00',
        durationMinutes: 60,
        difficulty: 'medium',
      });
    });
  });

  it('shows the task name on the event, not its time range (the axis already says when)', async () => {
    await seed();
    await renderInRouter(env, <CalendarPage />);
    const title = await screen.findByText('Созвон с командой');
    const event = title.closest('.fc-event');
    expect(event).not.toBeNull();
    expect(event?.textContent).not.toMatch(/10:00/);
    // The range stays one hover away.
    expect(event).toHaveAttribute('title', expect.stringContaining('Созвон с командой'));
  });

  it('stretches the day columns to the stored width and says how to change it', async () => {
    useSettingsStore.getState().patch({ 'calendar.column_width': 240 });
    await renderInRouter(env, <CalendarPage />);
    const header = (await screen.findAllByText(/^(пн|вт|ср|чт|пт|сб|вс), \d+$/))[0];
    // Seven columns of 240 px plus the time axis: the grid scrolls sideways.
    const inner = header?.closest('.lg-calendar > div');
    expect(inner).toHaveStyle({ minWidth: '1744px' });
    // Hovering a day header explains the drag.
    expect(header?.closest('.fc-col-header-cell')).toHaveAttribute(
      'title',
      expect.stringContaining('Потяните правую границу'),
    );
    // No width buttons any more: the border is dragged with the mouse.
    expect(screen.queryByRole('button', { name: /колонки дней|По ширине окна/ })).toBeNull();
  });

  it('hides and shows the "Без даты" list', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <CalendarPage />);
    expect(await screen.findByRole('complementary', { name: 'Без даты' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Список «Без даты»' }));
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Без даты' })).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Список «Без даты»' }));
    expect(await screen.findByRole('complementary', { name: 'Без даты' })).toBeInTheDocument();
  });
});
