// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { useSettingsStore } from '@/features/settings/store';
import { systemTimeZone } from '@/services/clock';
import { currentLogicalDate } from '@/services/logicalDate';
import type * as Core from '@/ui/charts/echartsCore';
import { generateDemoData } from '../../../../scripts/lib/demoData';
import { StatsPage } from './StatsPage';

/**
 * Runs the REAL ECharts over every chart option of the Stats page, drawn as SVG (jsdom has no
 * canvas). The structure tests elsewhere mock ECharts out; this one catches what they cannot: a
 * chart type or component that was never registered, or an option ECharts rejects.
 */
vi.mock('@/ui/charts/echartsCore', async (importOriginal) => {
  const original = await importOriginal<typeof Core>();
  const { SVGRenderer } = await import('echarts/renderers');
  original.echarts.use([SVGRenderer]);
  original.chartRuntime.renderer = 'svg';
  original.chartRuntime.width = 720;
  return original;
});

let env: AppEnv;

beforeAll(() => {
  // zrender measures text through a canvas context; jsdom has none, so give it a ruler.
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({ width: text.length * 6 }),
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

beforeEach(async () => {
  env = await setupAppEnv();
  generateDemoData(env.t.raw, {
    today: currentLogicalDate(),
    days: 200,
    seed: 11,
    timeZone: systemTimeZone(),
    dayStartHour: 4,
  });
});

afterEach(() => {
  env.dispose();
  vi.restoreAllMocks();
});

const CHARTS = [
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
];

describe('every Stats chart draws with the real ECharts', () => {
  it.each([
    ['30 дней', 'day'],
    ['Год', 'week'],
    ['Всё время', 'month'],
  ])(
    'period "%s" (%s buckets)',
    async (period) => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const spec = {
        '30 дней': { preset: '30d', from: null, to: null },
        Год: { preset: 'year', from: null, to: null },
        'Всё время': { preset: 'all', from: null, to: null },
      }[period] as { preset: '30d' | 'year' | 'all'; from: null; to: null };
      useSettingsStore
        .getState()
        .hydrate({ ...useSettingsStore.getState().settings, 'stats.range': spec });

      await renderInRouter(env, <StatsPage />);
      for (const title of CHARTS) {
        const card = await screen.findByRole('region', { name: title });
        await waitFor(
          () => {
            const svg = card.querySelector('svg');
            expect(svg, title).not.toBeNull();
            // Axes, bars, lines or cells: something was actually drawn.
            expect(card.querySelectorAll('path, rect, circle, text').length, title).toBeGreaterThan(
              3,
            );
          },
          { timeout: 5000 },
        );
      }
      expect(screen.queryByText('Не удалось построить график.')).not.toBeInTheDocument();
      const complaints = errors.mock.calls
        .map((call) => String(call[0]))
        .filter((text) => /not exists|Load it first|is not registered|Cannot read/i.test(text));
      expect(complaints).toEqual([]);
    },
    30_000,
  );

  it('the XP chart names its sources in the legend', async () => {
    await renderInRouter(env, <StatsPage />);
    const card = await screen.findByRole('region', { name: 'Опыт по времени' });
    await waitFor(() => {
      expect(card.textContent).toMatch(/Задачи/);
    });
    expect(card.textContent).toMatch(/Привычки/);
  });
});
