// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { useSettingsStore } from '@/features/settings/store';
import { useDashboardUi } from '../store';
import { DashboardPage } from './DashboardPage';

// ECharts needs a real canvas; the structure of the page is what these tests are about.
vi.mock('@/ui/charts/echartsCore', () => ({
  ReactEChartsCore: () => <div data-testid="echart" />,
  echarts: {},
  chartRuntime: { renderer: 'canvas', width: undefined },
}));

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  useDashboardUi.setState({ editing: false, drawerOpen: false });
});

afterEach(() => {
  env.dispose();
});

const region = (name: string): HTMLElement => screen.getByRole('region', { name });
const layout = () => useSettingsStore.getState().settings['dashboard.layout'];
const savedIds = (): string[] =>
  Object.values(layout())
    .flat()
    .map((item) => item.i);

describe('DashboardPage', () => {
  it('shows the default widgets: level, streak, tasks, habits, goals, upcoming, XP', async () => {
    await renderInRouter(env, <DashboardPage />);
    for (const title of [
      'Уровень',
      'Серия',
      'Задачи на сегодня',
      'Привычки сегодня',
      'Активные цели',
      'Ближайшее',
      'Опыт по дням',
    ]) {
      expect(await screen.findByRole('region', { name: title })).toBeInTheDocument();
    }
    expect(screen.queryByRole('region', { name: 'Цитата' })).not.toBeInTheDocument();
    // The XP chart loads lazily; it must come up instead of falling back to the error text.
    await waitFor(() => {
      expect(screen.getAllByTestId('echart').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Не удалось построить график.')).not.toBeInTheDocument();
  });

  it('shows calm empty states for a fresh installation', async () => {
    await renderInRouter(env, <DashboardPage />);
    expect(await screen.findByText('На сегодня ничего не запланировано.')).toBeInTheDocument();
    expect(await screen.findByText('На сегодня привычек нет.')).toBeInTheDocument();
    expect(await screen.findByText('Активных целей пока нет.')).toBeInTheDocument();
    expect(await screen.findByText('Начните серию сегодня.')).toBeInTheDocument();
  });

  it('lists a task of today and lets the player tick it right on the dashboard', async () => {
    const user = userEvent.setup();
    const { getTaskService } = await import('@/features/tasks/actions');
    const { currentLogicalDate } = await import('@/services/logicalDate');
    await getTaskService().createTask({
      title: 'Написать отчёт',
      scheduledDate: currentLogicalDate(),
    });
    await renderInRouter(env, <DashboardPage />);

    const widget = await screen.findByRole('region', { name: 'Задачи на сегодня' });
    expect(await within(widget).findByText('Написать отчёт')).toBeInTheDocument();
    await user.click(within(widget).getByRole('checkbox'));
    await waitFor(async () => {
      expect(await env.repos.xp.totalProfileXp()).toBeGreaterThan(0);
    });
  });

  it('edits the layout: remove a widget, add one from the library, reset', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <DashboardPage />);
    await screen.findByRole('region', { name: 'Серия' });

    // Nothing can be removed outside the edit mode.
    expect(screen.queryByRole('button', { name: /Убрать виджет/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Настроить' }));

    await user.click(
      within(region('Серия')).getByRole('button', { name: 'Убрать виджет «Серия»' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Серия' })).not.toBeInTheDocument();
    });
    expect(savedIds()).not.toContain('streak');
    expect(savedIds()).toContain('level_card');

    await user.click(screen.getByRole('button', { name: 'Виджеты' }));
    const library = await screen.findByRole('complementary', { name: 'Виджеты' });
    await user.click(within(library).getByRole('button', { name: 'Добавить виджет «Цитата»' }));
    expect(await screen.findByRole('region', { name: 'Цитата' })).toBeInTheDocument();
    expect(savedIds()).toContain('quote');
    // The library offers to remove what is on the dashboard now.
    expect(
      within(library).getByRole('button', { name: 'Убрать виджет «Цитата»' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Сбросить' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Цитата' })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('region', { name: 'Серия' })).toBeInTheDocument();
    expect(layout()).toEqual({});

    await user.click(screen.getByRole('button', { name: 'Готово' }));
    expect(screen.queryByRole('button', { name: 'Виджеты' })).not.toBeInTheDocument();
  });

  it('keeps an emptied dashboard empty and invites to add widgets', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <DashboardPage />);
    await screen.findByRole('region', { name: 'Серия' });
    await user.click(screen.getByRole('button', { name: 'Настроить' }));
    for (const title of [
      'Уровень',
      'Серия',
      'Задачи на сегодня',
      'Привычки сегодня',
      'Активные цели',
      'Ближайшее',
      'Опыт по дням',
    ]) {
      await user.click(
        within(region(title)).getByRole('button', { name: `Убрать виджет «${title}»` }),
      );
    }
    expect(await screen.findByText('На главной пока пусто')).toBeInTheDocument();
  });

  it('a widget has its own settings popover; the choice is stored', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <DashboardPage />);
    const widget = await screen.findByRole('region', { name: 'Ближайшее' });
    await user.click(within(widget).getByRole('button', { name: 'Настройки виджета «Ближайшее»' }));
    await user.click(await screen.findByRole('radio', { name: '30' }));
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['dashboard.widgets'].upcoming.days).toBe(30);
    });
    expect(await screen.findByText('В ближайшие 30 дней сроков нет.')).toBeInTheDocument();
  });

  it("the quote widget shows the player's own quotes", async () => {
    useSettingsStore.getState().hydrate({
      ...useSettingsStore.getState().settings,
      'dashboard.layout': { sm: [{ i: 'quote', x: 0, y: 0, w: 2, h: 3 }] },
      'dashboard.quotes': ['Делай, что должно'],
    });
    await renderInRouter(env, <DashboardPage />);
    const widget = await screen.findByRole('region', { name: 'Цитата' });
    expect(await within(widget).findByText('Делай, что должно')).toBeInTheDocument();
    // With one quote there is nothing to rotate to.
    expect(within(widget).queryByRole('button', { name: 'Другая цитата' })).not.toBeInTheDocument();
  });
});
