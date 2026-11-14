// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderHabitRoutes, renderInRouter } from '@tests/utils/renderRoutes';
import { currentLogicalDate } from '@/services/logicalDate';
import { getHabitService } from '../actions';
import { HabitsToday } from './HabitsToday';

// ECharts needs a real canvas; the page structure is what these tests are about.
vi.mock('./HabitCharts', () => ({
  YearHeatmap: () => <div>year-heatmap</div>,
  WeekdayBars: () => <div>weekday-bars</div>,
  ValueChart: () => <div>value-chart</div>,
}));

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

const today = (): string => currentLogicalDate();

describe('HabitsPage', () => {
  it('invites to create the first habit', async () => {
    await renderHabitRoutes(env, '/habits');
    expect(await screen.findByText('Привычек пока нет')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Новая привычка' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /ИИ: подобрать привычки/ })).toBeEnabled();
  });

  it('creates a habit from the dialog and opens its page', async () => {
    const user = userEvent.setup();
    await renderHabitRoutes(env, '/habits');
    await user.click((await screen.findAllByRole('button', { name: 'Новая привычка' }))[0]!);

    await user.type(await screen.findByLabelText('Название'), 'Зарядка');
    await user.click(screen.getByRole('radio', { name: 'Минуты' }));
    expect(screen.getByLabelText(/Цель на день/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Создать' }));

    expect(await screen.findByRole('heading', { name: 'Зарядка' })).toBeInTheDocument();
    const [habit] = await env.repos.habits.list();
    expect(habit).toMatchObject({ title: 'Зарядка', kind: 'duration', targetValue: 30 });
  });

  it('ticks today in the week grid and gives the XP', async () => {
    const user = userEvent.setup();
    await getHabitService().createHabit({ title: 'Зарядка', startDate: today() });
    await renderHabitRoutes(env, '/habits');

    const cells = await screen.findAllByRole('button', { name: /Зарядка.*не отмечено/ });
    // Eight days, the last one is today.
    expect(cells.length).toBeGreaterThanOrEqual(1);
    await user.click(cells.at(-1)!);

    await waitFor(async () => {
      expect(await env.repos.xp.totalProfileXp()).toBe(10);
    });
    expect(await screen.findByRole('button', { name: /Зарядка.*: выполнено/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Untick again.
    await user.click(screen.getByRole('button', { name: /Зарядка.*: выполнено/ }));
    await waitFor(async () => {
      expect(await env.repos.xp.totalProfileXp()).toBe(0);
    });
  });

  it('a counted habit opens a stepper instead of ticking at once', async () => {
    const user = userEvent.setup();
    const habit = await getHabitService().createHabit({
      title: 'Вода',
      kind: 'count',
      targetValue: 8,
      startDate: today(),
    });
    await renderHabitRoutes(env, '/habits');

    const cell = (await screen.findAllByRole('button', { name: /Вода.*не отмечено/ })).at(-1)!;
    await user.click(cell);
    const stepper = await screen.findByRole('group', { name: /Отметка привычки «Вода»/ });
    await user.click(within(stepper).getByRole('button', { name: 'Больше' }));
    await user.click(within(stepper).getByRole('button', { name: 'Больше' }));

    await waitFor(async () => {
      expect((await env.repos.habits.getLog(habit.id, today()))?.value).toBe(2);
    });
    expect((await env.repos.habits.getLog(habit.id, today()))?.status).toBe('partial');

    await user.click(within(stepper).getByRole('button', { name: 'Выполнено полностью' }));
    await waitFor(async () => {
      expect((await env.repos.habits.getLog(habit.id, today()))?.status).toBe('done');
    });
  });

  it('shows the weekly progress of a "times per week" habit', async () => {
    await getHabitService().createHabit({
      title: 'Спортзал',
      schedule: { type: 'times_per_week', n: 3 },
      // Started a week ago: a habit started mid-week gets a prorated target (0/1 on a Saturday).
      startDate: new Date(Date.parse(`${today()}T00:00:00Z`) - 7 * 86_400_000)
        .toISOString()
        .slice(0, 10),
    });
    await renderHabitRoutes(env, '/habits');
    expect(await screen.findByText('0/3 на этой неделе')).toBeInTheDocument();
    expect(screen.getByText('3 раза в неделю')).toBeInTheDocument();
  });

  it('keeps archived habits in a collapsible section', async () => {
    const user = userEvent.setup();
    const habit = await getHabitService().createHabit({ title: 'Старая', startDate: today() });
    await getHabitService().archiveHabit(habit.id);
    await getHabitService().createHabit({ title: 'Новая', startDate: today() });
    await renderHabitRoutes(env, '/habits');

    expect(await screen.findByRole('link', { name: 'Новая' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Старая' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /В архиве: 1/ }));
    expect(await screen.findByRole('link', { name: 'Старая' })).toBeInTheDocument();
  });

  it('only rest days are dashes: a weekday habit is not tickable on other days', async () => {
    const all = [1, 2, 3, 4, 5, 6, 7];
    // Every day except today's weekday.
    const todayIso = new Date(`${today()}T00:00:00Z`).getUTCDay() || 7;
    await getHabitService().createHabit({
      title: 'Редкая',
      schedule: { type: 'weekdays', days: all.filter((day) => day !== todayIso) },
      startDate: today(),
    });
    await renderHabitRoutes(env, '/habits');
    await screen.findByRole('link', { name: 'Редкая' });
    expect(screen.getAllByRole('img', { name: /не по расписанию/ }).length).toBeGreaterThan(0);
  });
});

describe('HabitDetailPage', () => {
  it('shows the numbers, the charts and the log of a habit', async () => {
    const habit = await getHabitService().createHabit({
      title: 'Чтение',
      kind: 'duration',
      targetValue: 30,
      startDate: today(),
    });
    await getHabitService().logHabit(habit.id, today(), { value: 30, note: 'Глава 3' });
    await renderHabitRoutes(env, `/habits/${habit.id}`);

    expect(await screen.findByRole('heading', { name: 'Чтение' })).toBeInTheDocument();
    expect(screen.getByText('Текущая серия')).toBeInTheDocument();
    expect(await screen.findByText('year-heatmap')).toBeInTheDocument();
    expect(screen.getByText('weekday-bars')).toBeInTheDocument();
    expect(screen.getByText('value-chart')).toBeInTheDocument(); // duration habits only
    expect(screen.getByDisplayValue('Глава 3')).toBeInTheDocument();
  });

  it('edits the habit, archives it and deletes it', async () => {
    const user = userEvent.setup();
    const habit = await getHabitService().createHabit({ title: 'Йога', startDate: today() });
    await renderHabitRoutes(env, `/habits/${habit.id}`);

    await user.click(await screen.findByRole('button', { name: 'Изменить' }));
    const name = await screen.findByLabelText('Название');
    await user.clear(name);
    await user.type(name, 'Йога утром');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(async () => {
      expect((await env.repos.habits.get(habit.id))?.title).toBe('Йога утром');
    });

    await user.click(await screen.findByRole('button', { name: 'В архив' }));
    expect(await screen.findByText('В архиве')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Удалить' }));
    expect(await screen.findByText('Привычек пока нет')).toBeInTheDocument();
  });

  it('logs a day through the dialog', async () => {
    const user = userEvent.setup();
    const habit = await getHabitService().createHabit({ title: 'Дневник', startDate: today() });
    await renderHabitRoutes(env, `/habits/${habit.id}`);
    await user.click(await screen.findByRole('button', { name: 'Отметить день' }));
    await user.type(await screen.findByLabelText('Заметка'), 'Хороший день');
    await user.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(async () => {
      expect(await env.repos.habits.getLog(habit.id, today())).toMatchObject({
        status: 'done',
        note: 'Хороший день',
      });
    });
  });

  it('says so when the habit does not exist', async () => {
    await renderHabitRoutes(env, '/habits/nope');
    expect(await screen.findByText('Такой привычки нет')).toBeInTheDocument();
  });
});

describe('HabitsToday (the Today checklist)', () => {
  it('lists habits due today and ticks them', async () => {
    const user = userEvent.setup();
    const habit = await getHabitService().createHabit({ title: 'Стакан воды', startDate: today() });
    await getHabitService().createHabit({
      title: 'Не сегодня',
      startDate: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10),
    });
    await renderInRouter(env, <HabitsToday />);

    expect(await screen.findByText('Привычки на сегодня')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Стакан воды' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Не сегодня' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Отметить «Стакан воды»' }));
    await waitFor(async () => {
      expect((await env.repos.habits.getLog(habit.id, today()))?.status).toBe('done');
    });
    expect(
      await screen.findByRole('checkbox', { name: 'Снять отметку «Стакан воды»' }),
    ).toBeChecked();
  });

  it('count habits get a stepper that fills the amount', async () => {
    const user = userEvent.setup();
    const habit = await getHabitService().createHabit({
      title: 'Вода',
      kind: 'count',
      targetValue: 3,
      startDate: today(),
    });
    await renderInRouter(env, <HabitsToday />);
    const group = await screen.findByRole('group', { name: 'Вода' });
    await user.click(within(group).getByRole('button', { name: 'Больше' }));
    await waitFor(async () => {
      expect((await env.repos.habits.getLog(habit.id, today()))?.value).toBe(1);
    });
    await user.click(screen.getByRole('checkbox', { name: 'Отметить «Вода»' }));
    await waitFor(async () => {
      expect((await env.repos.habits.getLog(habit.id, today()))?.status).toBe('done');
    });
  });

  it('renders nothing when no habit is due', async () => {
    const { container } = await renderInRouter(env, <HabitsToday />);
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });
});
