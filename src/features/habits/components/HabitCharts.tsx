/**
 * The charts of a habit's page (docs/features/habits.md "Detail view"): a year heatmap, completion
 * by weekday and the value chart. ECharts is imported module by module and this file is loaded
 * lazily, so the heavy part never slows the Today screen down.
 */
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts';
import {
  CalendarComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { heatmapCells, valueSeries, weekdayRates } from '@/domain/habits/stats';
import type { HabitView } from '@/domain/habits/view';
import { addDays, diffDays, type LogicalDate, type WeekStart } from '@/domain/time';
import { useSetting } from '../../settings/hooks';
import { ReactEChartsCore } from './echarts';
import { useFormatters } from '@/ui/useFormatters';

echarts.use([
  BarChart,
  HeatmapChart,
  LineChart,
  CalendarComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

interface ChartColors {
  accent: string;
  text: string;
  muted: string;
  faint: string;
  surface: string;
  sunken: string;
  border: string;
  info: string;
}

/** Reads the design tokens the charts need; re-read whenever the theme or accent changes. */
function useChartColors(): ChartColors {
  const themeId = useSetting('appearance.theme_id');
  const mode = useSetting('appearance.mode');
  const accent = useSetting('appearance.accent_override');
  return useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string): string =>
      style.getPropertyValue(name).trim() || fallback;
    return {
      accent: read('--accent', '#6b8afd'),
      text: read('--text', '#e6e6e6'),
      muted: read('--text-muted', '#9a9a9a'),
      faint: read('--text-faint', '#6a6a6a'),
      surface: read('--bg-elevated', '#1b1b1d'),
      sunken: read('--bg-sunken', '#141416'),
      border: read('--border', '#2a2a2e'),
      info: read('--info', '#5aa9d6'),
    };
    // The token values change with these settings; the dependencies are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeId, mode, accent]);
}

function mix(color: string, over: string, share: number): string {
  return `color-mix(in srgb, ${color} ${String(Math.round(share * 100))}%, ${over})`;
}

/** The year heatmap: one square per day, the colour says how much of the target was done. */
export function YearHeatmap({
  view,
  today,
  weekStart,
}: {
  view: HabitView;
  today: LogicalDate;
  weekStart: WeekStart;
}): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const colors = useChartColors();

  const option = useMemo(() => {
    const from = addDays(today, -364);
    const cells = new Map(heatmapCells(view.habit, view.logs, from, today).map((c) => [c.date, c]));
    const data: [string, number][] = [];
    for (let date = from; date <= today; date = addDays(date, 1)) {
      const cell = cells.get(date);
      // 0 = nothing, 1 = under half, 2 = over half, 3 = full, 4 = frozen.
      let level = 0;
      if (cell?.status === 'frozen') level = 4;
      else if (cell) level = cell.share >= 1 ? 3 : cell.share >= 0.5 ? 2 : 1;
      data.push([date, level]);
    }
    const firstDay = weekStart === 'sunday' ? 0 : weekStart === 'saturday' ? 6 : 1;
    const months = Array.from({ length: 12 }, (_, index) =>
      new Intl.DateTimeFormat(f.locale, { month: 'short', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2026, index, 1)),
      ),
    );
    const weekdays = Array.from({ length: 7 }, (_, index) =>
      new Intl.DateTimeFormat(f.locale, { weekday: 'short', timeZone: 'UTC' }).format(
        new Date(Date.UTC(2026, 10, 1 + index)),
      ),
    ); // Sunday first, as ECharts expects
    return {
      animation: false,
      tooltip: {
        formatter: (param: { value: [string, number] }) => {
          const [date, level] = param.value;
          const log = view.logs.get(date);
          const detail =
            level === 4
              ? t('detail.cell_frozen')
              : log && (log.status === 'done' || log.status === 'partial')
                ? view.habit.kind === 'boolean'
                  ? t('detail.cell_done')
                  : `${f.number(log.value)} / ${f.number(view.habit.targetValue)}`
                : t('detail.cell_empty');
          return `${f.longDate(date)}<br/>${detail}`;
        },
      },
      visualMap: {
        show: false,
        type: 'piecewise',
        pieces: [
          { value: 0, color: colors.sunken },
          { value: 1, color: mix(colors.accent, colors.sunken, 0.35) },
          { value: 2, color: mix(colors.accent, colors.sunken, 0.65) },
          { value: 3, color: colors.accent },
          { value: 4, color: colors.info },
        ],
      },
      calendar: {
        top: 22,
        left: 34,
        right: 8,
        bottom: 4,
        cellSize: ['auto', 13],
        range: [from, today],
        orient: 'horizontal',
        splitLine: { show: false },
        itemStyle: { borderWidth: 2, borderColor: colors.surface, color: colors.sunken },
        yearLabel: { show: false },
        monthLabel: { nameMap: months, color: colors.faint, fontSize: 11 },
        dayLabel: { firstDay, nameMap: weekdays, color: colors.faint, fontSize: 10 },
      },
      series: [{ type: 'heatmap', coordinateSystem: 'calendar', data }],
    };
  }, [view, today, weekStart, colors, f, t]);

  return (
    <div role="img" aria-label={t('detail.heatmap')}>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        notMerge
        style={{ height: 150, width: '100%' }}
        opts={{ renderer: 'canvas' }}
      />
    </div>
  );
}

/** Completion rate by weekday over the last 90 days. */
export function WeekdayBars({
  view,
  today,
  weekStart,
}: {
  view: HabitView;
  today: LogicalDate;
  weekStart: WeekStart;
}): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const partial = useSetting('habits.partial_keeps_streak');
  const colors = useChartColors();

  const option = useMemo(() => {
    const rates = weekdayRates(view.habit, view.logs, addDays(today, -89), today, {
      today,
      weekStart,
      partialKeepsStreak: partial,
    });
    const firstIso = weekStart === 'sunday' ? 7 : weekStart === 'saturday' ? 6 : 1;
    const ordered = [...rates].sort(
      (a, b) => ((a.weekday - firstIso + 7) % 7) - ((b.weekday - firstIso + 7) % 7),
    );
    return {
      animation: false,
      grid: { top: 12, left: 34, right: 8, bottom: 24 },
      tooltip: {
        trigger: 'axis',
        formatter: (params: { dataIndex: number }[]) => {
          const index = params[0]?.dataIndex ?? 0;
          const rate = ordered[index];
          if (!rate) return '';
          return `${f.capitalize(f.weekday(rate.weekday, 'long'))}<br/>${
            rate.rate === null
              ? t('detail.no_data')
              : `${String(Math.round(rate.rate * 100))}% (${String(rate.done)}/${String(rate.scheduled)})`
          }`;
        },
      },
      xAxis: {
        type: 'category',
        data: ordered.map((rate) => f.capitalize(f.weekday(rate.weekday, 'short'))),
        axisLine: { lineStyle: { color: colors.border } },
        axisTick: { show: false },
        axisLabel: { color: colors.muted },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        interval: 50,
        axisLabel: { color: colors.faint, formatter: '{value}%' },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: colors.accent, borderRadius: [3, 3, 0, 0] },
          data: ordered.map((rate) => Math.round((rate.rate ?? 0) * 100)),
        },
      ],
    };
  }, [view, today, weekStart, partial, colors, f, t]);

  return (
    <div role="img" aria-label={t('detail.weekday_chart')}>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        notMerge
        style={{ height: 170, width: '100%' }}
        opts={{ renderer: 'canvas' }}
      />
    </div>
  );
}

/** What was logged day by day over the last 60 days, with the target as a dashed line. */
export function ValueChart({ view, today }: { view: HabitView; today: LogicalDate }): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const colors = useChartColors();

  const option = useMemo(() => {
    const from = addDays(today, -59);
    const points = new Map(valueSeries(view.logs, from, today).map((p) => [p.date, p.value]));
    const dates = Array.from({ length: diffDays(from, today) + 1 }, (_, i) => addDays(from, i));
    return {
      animation: false,
      grid: { top: 14, left: 40, right: 8, bottom: 24 },
      tooltip: {
        trigger: 'axis',
        formatter: (params: { dataIndex: number; value: number | null }[]) => {
          const first = params[0];
          const date = dates[first?.dataIndex ?? 0] ?? from;
          return `${f.longDate(date)}<br/>${first?.value == null ? t('detail.cell_empty') : f.number(first.value)}`;
        },
      },
      xAxis: {
        type: 'category',
        data: dates.map((date) => f.shortDate(date)),
        axisLine: { lineStyle: { color: colors.border } },
        axisTick: { show: false },
        axisLabel: { color: colors.faint, interval: 9 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLabel: { color: colors.faint },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 10,
          itemStyle: { color: colors.accent, borderRadius: [2, 2, 0, 0] },
          data: dates.map((date) => points.get(date) ?? null),
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: colors.muted, type: 'dashed' },
            label: { color: colors.muted, formatter: t('detail.target_line') },
            data: [{ yAxis: view.habit.targetValue }],
          },
        },
      ],
    };
  }, [view, today, colors, f, t]);

  return (
    <div role="img" aria-label={t('detail.value_chart')}>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        notMerge
        style={{ height: 170, width: '100%' }}
        opts={{ renderer: 'canvas' }}
      />
    </div>
  );
}
