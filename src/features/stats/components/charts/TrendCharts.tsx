import { useCallback, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { GoalLinesView, MoodView } from '@/domain/stats/types';
import { Chart } from '@/ui/charts/Chart';
import { asParams, escapeHtml, tooltipRow } from '@/ui/charts/tooltip';
import type { ChartColors } from '@/ui/charts/useChartTheme';
import { useFormatters } from '@/ui/useFormatters';
import { useBucketLabel } from '../../format';
import type { Granularity } from '@/domain/stats/range';

/** Progress % of the goals that are under way, from the daily snapshots. */
export function GoalLinesChart({
  view,
  granularity,
}: {
  view: GoalLinesView;
  granularity: Granularity;
}): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const label = useBucketLabel(granularity);
  const build = useCallback(
    (c: ChartColors) => {
      const fallback = [
        c.accent,
        c.info,
        c.success,
        c.warning,
        c.epic,
        c.legendary,
        c.danger,
        c.muted,
      ];
      return {
        grid: { left: 8, right: 8, top: 34, bottom: 4, containLabel: true },
        legend: {
          top: 0,
          type: 'scroll',
          formatter: (name: string): string => (name.length > 24 ? `${name.slice(0, 23)}…` : name),
        },
        tooltip: {
          trigger: 'axis',
          formatter: (params: unknown): string => {
            const rows = asParams(params).filter(
              (row) => row.value !== null && row.value !== undefined,
            );
            const head = rows[0]?.axisValueLabel ?? '';
            return `${head}${rows.map((row) => tooltipRow(row.marker, row.seriesName ?? '', `${f.number(Number(row.value))} %`)).join('')}`;
          },
        },
        xAxis: {
          type: 'category',
          data: view.keys.map(label),
          boundaryGap: false,
          axisLabel: { hideOverlap: true },
        },
        yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value} %' } },
        series: view.lines.map((line, index) => ({
          name: line.title,
          type: 'line',
          data: line.values,
          connectNulls: true,
          showSymbol: view.keys.length <= 40,
          symbolSize: 5,
          lineStyle: { width: 2, color: line.color ?? fallback[index % fallback.length] },
          itemStyle: { color: line.color ?? fallback[index % fallback.length] },
        })),
      };
    },
    [view, label, f],
  );
  return <Chart build={build} label={t('charts.goals.title')} height={260} />;
}

/** Mood and energy from the daily reviews (1–5), with tasks done as faint bars behind them. */
export function MoodChart({ view }: { view: MoodView }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const build = useCallback(
    (c: ChartColors) => ({
      grid: { left: 8, right: 8, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, right: 0 },
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown): string => {
          const rows = asParams(params).filter(
            (row) => row.value !== null && row.value !== undefined,
          );
          const head = rows[0]?.axisValueLabel ?? '';
          return `${escapeHtml(head)}${rows.map((row) => tooltipRow(row.marker, row.seriesName ?? '', f.number(Number(row.value)))).join('')}`;
        },
      },
      xAxis: {
        type: 'category',
        data: view.keys.map((key) => f.shortDate(key)),
        axisLabel: { hideOverlap: true },
      },
      yAxis: [
        { type: 'value', min: 1, max: 5, interval: 1 },
        { type: 'value', minInterval: 1, splitLine: { show: false }, show: false },
      ],
      series: [
        {
          name: t('charts.mood.tasks'),
          type: 'bar',
          yAxisIndex: 1,
          data: view.tasksDone,
          barMaxWidth: 14,
          itemStyle: { color: c.borderStrong, opacity: 0.35 },
        },
        {
          name: t('charts.mood.mood'),
          type: 'line',
          data: view.mood,
          connectNulls: true,
          symbolSize: 6,
          lineStyle: { width: 2, color: c.accent },
          itemStyle: { color: c.accent },
        },
        {
          name: t('charts.mood.energy'),
          type: 'line',
          data: view.energy,
          connectNulls: true,
          symbolSize: 6,
          lineStyle: { width: 2, color: c.success },
          itemStyle: { color: c.success },
        },
      ],
    }),
    [view, t, f],
  );
  return <Chart build={build} label={t('charts.mood.title')} height={240} />;
}
