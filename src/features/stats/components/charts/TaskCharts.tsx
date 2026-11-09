import { useCallback, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { HourMatrixView, TasksView } from '@/domain/stats/types';
import { Chart } from '@/ui/charts/Chart';
import { asParams, tooltipRow } from '@/ui/charts/tooltip';
import { withAlpha, type ChartColors } from '@/ui/charts/useChartTheme';
import { useFormatters } from '@/ui/useFormatters';
import { useBucketLabel } from '../../format';

/** Finished tasks per bucket (bars) and the completion rate against the plan (line). */
export function TasksCompletedChart({ view }: { view: TasksView }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const label = useBucketLabel(view.granularity);

  const build = useCallback(
    (c: ChartColors) => ({
      grid: { left: 8, right: 8, top: 30, bottom: 4, containLabel: true },
      legend: { top: 0, right: 0 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown): string => {
          const rows = asParams(params);
          const head = rows[0]?.axisValueLabel ?? '';
          const index = view.keys.findIndex((key) => label(key) === head);
          const planned = view.planned[index] ?? 0;
          const body = rows
            .filter((row) => row.value !== null && row.value !== undefined)
            .map((row) =>
              tooltipRow(
                row.marker,
                row.seriesName ?? '',
                row.seriesName === t('charts.tasks.rate')
                  ? `${f.number(Number(row.value))} %`
                  : f.number(Number(row.value)),
              ),
            )
            .join('');
          return `${head}${body}${tooltipRow('', t('charts.tasks.planned'), f.number(planned))}`;
        },
      },
      xAxis: { type: 'category', data: view.keys.map(label), axisLabel: { hideOverlap: true } },
      yAxis: [
        { type: 'value', minInterval: 1 },
        {
          type: 'value',
          min: 0,
          max: 100,
          splitLine: { show: false },
          axisLabel: { formatter: '{value} %' },
        },
      ],
      series: [
        {
          name: t('charts.tasks.done'),
          type: 'bar',
          data: view.done,
          barMaxWidth: 26,
          itemStyle: { color: withAlpha(c.accent, 0.85), borderRadius: [2, 2, 0, 0] },
        },
        {
          name: t('charts.tasks.rate'),
          type: 'line',
          yAxisIndex: 1,
          data: view.rate.map((rate) => (rate === null ? null : Math.round(rate * 100))),
          connectNulls: true,
          showSymbol: view.keys.length <= 40,
          symbolSize: 5,
          lineStyle: { width: 2, color: c.success },
          itemStyle: { color: c.success },
        },
      ],
    }),
    [view, label, t, f],
  );
  return <Chart build={build} label={t('charts.tasks.title')} height={260} />;
}

/** When tasks get finished: weekday rows × the hours of the logical day. */
export function HourMatrixChart({ view }: { view: HourMatrixView }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();

  const build = useCallback(
    (c: ChartColors) => {
      // Every cell is drawn (empty ones as the sunken surface), the busy ones fade into the accent.
      const counts = new Map(view.cells.map(([x, y, count]) => [y * 24 + x, count]));
      const cells = view.weekdays.flatMap((_, y) =>
        view.hours.map((__, x) => [x, y, counts.get(y * 24 + x) ?? 0]),
      );
      return {
        grid: { left: 8, right: 8, top: 8, bottom: 28, containLabel: true },
        tooltip: {
          formatter: (param: { value: [number, number, number] }): string => {
            const [x, y, count] = param.value;
            const day = f.weekday(view.weekdays[y] ?? 1, 'long');
            const hour = String(view.hours[x] ?? 0).padStart(2, '0');
            return `${f.capitalize(day)}, ${hour}:00<br/><b>${t('charts.hours.tasks', { count })}</b>`;
          },
        },
        xAxis: {
          type: 'category',
          data: view.hours.map((hour) => String(hour)),
          splitArea: { show: false },
          axisLabel: { interval: 1 },
        },
        yAxis: {
          type: 'category',
          inverse: true,
          data: view.weekdays.map((weekday) => f.weekday(weekday, 'short')),
          axisLine: { show: false },
        },
        visualMap: {
          show: false,
          min: 0,
          max: Math.max(1, view.max),
          inRange: { color: [c.sunken, withAlpha(c.accent, 0.45), c.accent] },
        },
        series: [
          {
            type: 'heatmap',
            data: cells,
            itemStyle: { borderWidth: 2, borderColor: c.surface, borderRadius: 3 },
          },
        ],
      };
    },
    [view, t, f],
  );
  return <Chart build={build} label={t('charts.hours.title')} height={230} />;
}
