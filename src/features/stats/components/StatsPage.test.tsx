// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { useSettingsStore } from '@/features/settings/store';
import { systemTimeZone } from '@/services/clock';
import { currentLogicalDate } from '@/services/logicalDate';
import { ToastViewport } from '@/ui/toast/ToastViewport';
import { generateDemoData } from '../../../../scripts/lib/demoData';
import type * as Platform from '@/services/platform';
import { StatsPage } from './StatsPage';

// ECharts needs a real canvas; the structure of the page and its data are what is tested here.
vi.mock('@/ui/charts/echartsCore', () => ({
  ReactEChartsCore: () => <div data-testid="echart" />,
  echarts: {},
  chartRuntime: { renderer: 'canvas', width: undefined },
}));

/** The page with the toast stack, as the shell mounts them together. */
async function renderPage(): Promise<void> {
  await renderInRouter(
    env,
    <>
      <StatsPage />
      <ToastViewport />
    </>,
  );
}

const { saveTextFile } = vi.hoisted(() => ({
  saveTextFile: vi.fn<(name: string, contents: string) => Promise<string | null>>(),
}));
vi.mock('@/services/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof Platform>()),
  saveTextFile,
}));

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  saveTextFile.mockReset();
  saveTextFile.mockResolvedValue('C:/Users/me/report.csv');
});

afterEach(() => {
  env.dispose();
});

function seed(days = 120): void {
  generateDemoData(env.t.raw, {
    today: currentLogicalDate(),
    days,
    seed: 7,
    timeZone: systemTimeZone(),
    dayStartHour: 4,
  });
}

describe('StatsPage', () => {
  it('shows the empty state and zero tiles on a fresh installation', async () => {
    await renderPage();
    expect(await screen.findByText('Пока считать нечего')).toBeInTheDocument();
    const tiles = within(screen.getByRole('list', { name: 'Главные числа периода' }));
    expect(tiles.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.queryByTestId('echart')).not.toBeInTheDocument();
  });

  it('draws a card for every chart and the eight KPI tiles with data', async () => {
    seed();
    await renderPage();
    for (const title of [
      'Опыт по времени',
      'Рост уровня',
      'Выполненные задачи',
      'Тепловая карта опыта',
      'Куда ушло время',
      'Продуктивность по часам',
      'Постоянство привычек',
      'Радар навыков',
      'Прогресс целей',
      'Настроение и энергия',
    ]) {
      expect(await screen.findByRole('region', { name: title })).toBeInTheDocument();
    }
    const tiles = within(screen.getByRole('list', { name: 'Главные числа периода' }));
    expect(tiles.getByText('Опыт')).toBeInTheDocument();
    expect(tiles.getByText('Часов фокуса')).toBeInTheDocument();
    // Seeded data has XP, so no chart falls back to its empty state except the unfilled ones.
    await waitFor(() => {
      expect(screen.getAllByTestId('echart').length).toBeGreaterThanOrEqual(8);
    });
  });

  it('shows the change against the previous period, and can switch it off', async () => {
    const user = userEvent.setup();
    seed();
    await renderPage();
    const tiles = await screen.findByRole('list', { name: 'Главные числа периода' });
    await waitFor(() => {
      expect(within(tiles).getAllByTitle('По сравнению с прошлым периодом').length).toBeGreaterThan(
        0,
      );
    });

    await user.click(screen.getByRole('switch', { name: 'Сравнить с прошлым периодом' }));
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['stats.compare']).toBe(false);
    });
    await waitFor(() => {
      expect(
        within(screen.getByRole('list', { name: 'Главные числа периода' })).queryAllByTitle(
          'По сравнению с прошлым периодом',
        ),
      ).toHaveLength(0);
    });
  });

  it('changes the period and remembers it', async () => {
    const user = userEvent.setup();
    seed();
    await renderPage();
    await screen.findByRole('region', { name: 'Опыт по времени' });
    expect(screen.getByRole('radio', { name: '30 дней' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: '7 дней' }));
    await waitFor(() => {
      expect(useSettingsStore.getState().settings['stats.range'].preset).toBe('7d');
    });
    expect(screen.getByRole('radio', { name: '7 дней' })).toBeChecked();

    // "Всё время" has nothing before it, so comparing is switched off for it.
    await user.click(screen.getByRole('radio', { name: 'Всё время' }));
    expect(
      await screen.findByRole('switch', { name: 'Сравнить с прошлым периодом' }),
    ).toBeDisabled();

    await user.click(screen.getByRole('radio', { name: 'Свой' }));
    expect(await screen.findByLabelText('С')).toBeInTheDocument();
    expect(screen.getByLabelText('По')).toBeInTheDocument();
  });

  it('exports the data behind a chart as CSV through the save dialog', async () => {
    const user = userEvent.setup();
    seed();
    await renderPage();
    const card = await screen.findByRole('region', { name: 'Опыт по времени' });
    await user.click(within(card).getByRole('button', { name: 'Меню графика «Опыт по времени»' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Экспорт в CSV' }));

    await waitFor(() => {
      expect(saveTextFile).toHaveBeenCalledTimes(1);
    });
    const [name, contents] = saveTextFile.mock.calls[0] ?? ['', ''];
    expect(name).toMatch(/^xp-over-time_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(contents.startsWith('\uFEFFperiod_start;tasks;')).toBe(true);
    expect(contents.split('\r\n').length).toBeGreaterThan(20);
    expect(await screen.findByText('Файл сохранён')).toBeInTheDocument();
  });

  it('uses a comma delimiter when the setting asks for it', async () => {
    const user = userEvent.setup();
    seed();
    useSettingsStore
      .getState()
      .hydrate({ ...useSettingsStore.getState().settings, 'stats.csv_delimiter': 'comma' });
    await renderPage();
    const card = await screen.findByRole('region', { name: 'Рост уровня' });
    await user.click(within(card).getByRole('button', { name: 'Меню графика «Рост уровня»' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Экспорт в CSV' }));
    await waitFor(() => {
      expect(saveTextFile).toHaveBeenCalled();
    });
    expect(saveTextFile.mock.calls[0]?.[1].startsWith('\uFEFFdate,total_xp')).toBe(true);
  });

  it('does not report an error when the save dialog is cancelled', async () => {
    const user = userEvent.setup();
    seed();
    saveTextFile.mockResolvedValue(null);
    await renderPage();
    const card = await screen.findByRole('region', { name: 'Опыт по времени' });
    await user.click(within(card).getByRole('button', { name: 'Меню графика «Опыт по времени»' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Экспорт в CSV' }));
    await waitFor(() => {
      expect(saveTextFile).toHaveBeenCalled();
    });
    expect(screen.queryByText('Файл сохранён')).not.toBeInTheDocument();
    expect(screen.queryByText('Не удалось сохранить файл')).not.toBeInTheDocument();
  });

  it('reports a failed export with a toast', async () => {
    const user = userEvent.setup();
    seed();
    saveTextFile.mockRejectedValue(new Error('disk full'));
    await renderPage();
    const card = await screen.findByRole('region', { name: 'Опыт по времени' });
    await user.click(within(card).getByRole('button', { name: 'Меню графика «Опыт по времени»' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Экспорт в CSV' }));
    expect(await screen.findByText('Не удалось сохранить файл')).toBeInTheDocument();
    expect(screen.getByText('disk full')).toBeInTheDocument();
  });
});
