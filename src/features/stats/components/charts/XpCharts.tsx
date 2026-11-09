import { useCallback, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { LevelProgressView, XpStackView } from '@/domain/stats/types';
import { Chart } from '@/ui/charts/Chart';
import { asParams, tooltipRow } from '@/ui/charts/tooltip';
import type { ChartColors } from '@/ui/charts/useChartTheme';
import { useFormatters } from '@/ui/useFormatters';
import { useBucketLabel, xpGroupColors } from '../../format';

/** XP per day / week / month, stacked by source; penalties hang below the axis. */
export function XpOverTimeChart({ view }: { view: XpStackView }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const label = useBucketLabel(view.granularity);

  const build = useCallback(
    (c: ChartColors) => {
      const palette = xpGroupColors(c);
      return {
        grid: { left: 8, right: 8, top: 30, bottom: 4, containLabel: true },
        legend: { top: 0, right: 0 },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          formatter: (params: unknown): string => {
            const rows = asParams(params);
            const head = rows[0]?.axisValueLabel ?? '';
            const body = rows
              .filter((row) => Number(row.value) !== 0)
              .map((row) =>
                tooltipRow(row.marker, row.seriesName ?? '', `${f.number(Number(row.value))} XP`),
              )
              .join('');
            return `${head}${body}`;
          },
        },
        xAxis: { type: 'category', data: view.keys.map(label), axisLabel: { hideOverlap: true } },
        yAxis: { type: 'value', axisLabel: { formatter: (v: number) => f.number(v) } },
        series: view.series.map((entry) => ({
          name: t(`xp_group.${entry.group}`),
          type: 'bar',
          stack: 'xp',
          data: entry.values,
          barMaxWidth: 26,
          itemStyle: {
            color: palette[entry.group],
            borderRadius: entry.group === 'penalties' ? [0, 0, 2, 2] : 0,
          },
        })),
      };
    },
    [view, label, t, f],
  );
  return <Chart build={build} label={t('charts.xp.title')} height={260} />;
}

/** Cumulative XP with the level thresholds as guide lines and level-up markers. */
export function LevelProgressChart({
  view,
  granularityLabel,
}: {
  view: LevelProgressView;
  granularityLabel: (date: string) => string;
}): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();

  const build = useCallback(
    (c: ChartColors) => {
      const labels = view.points.map((point) => granularityLabel(point.date));
      const indexFor = (date: string): number => {
        const found = view.points.findIndex((point) => point.date >= date);
        return found === -1 ? view.points.length - 1 : found;
      };
      return {
        grid: { left: 8, right: 36, top: 16, bottom: 4, containLabel: true },
        tooltip: {
          trigger: 'axis',
          formatter: (params: unknown): string => {
            const row = asParams(params)[0];
            return `${row?.axisValueLabel ?? ''}${tooltipRow(row?.marker, t('charts.level.total'), `${f.number(Number(row?.value))} XP`)}`;
          },
        },
        xAxis: {
          type: 'category',
          data: labels,
          boundaryGap: false,
          axisLabel: { hideOverlap: true },
        },
        yAxis: { type: 'value', scale: true, axisLabel: { formatter: (v: number) => f.number(v) } },
        series: [
          {
            type: 'line',
            data: view.points.map((point) => point.total),
            showSymbol: false,
            smooth: false,
            lineStyle: { width: 2, color: c.accent },
            areaStyle: { color: c.accent, opacity: 0.08 },
            markLine: {
              silent: true,
              symbol: 'none',
              lineStyle: { color: c.borderStrong, type: 'dashed', opacity: 0.8 },
              label: {
                position: 'end',
                color: c.faint,
                formatter: (param: { name?: string }): string => param.name ?? '',
              },
              data: view.thresholds.map((threshold) => ({
                yAxis: threshold.xp,
                name: t('charts.level.level_short', { level: threshold.level }),
              })),
            },
            markPoint: {
              symbol: 'circle',
              symbolSize: 9,
              itemStyle: { color: c.surface, borderColor: c.accent, borderWidth: 2 },
              label: { show: false },
              tooltip: {
                formatter: (param: { name?: string }): string => param.name ?? '',
              },
              data: view.markers.map((marker) => ({
                coord: [indexFor(marker.date), marker.totalXp],
                name: `${t('charts.level.level_short', { level: marker.level })} · ${f.shortDate(marker.date)}`,
              })),
            },
          },
        ],
      };
    },
    [view, granularityLabel, t, f],
  );
  return <Chart build={build} label={t('charts.level.title')} height={240} />;
}
