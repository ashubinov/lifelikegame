import { useCallback, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Chart } from '@/ui/charts/Chart';
import { escapeHtml } from '@/ui/charts/tooltip';
import { withAlpha, type ChartColors } from '@/ui/charts/useChartTheme';
import { useFormatters } from '@/ui/useFormatters';
import type { DayXp } from '../../hooks';

/** XP per day as slim bars (the `xp_chart` widget). Loaded lazily: ECharts is heavy. */
export default function XpDaysChart({
  days,
  height,
}: {
  days: DayXp[];
  height: number;
}): ReactElement {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const build = useCallback(
    (c: ChartColors) => ({
      grid: { left: 4, right: 4, top: 8, bottom: 2, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown): string => {
          const row = (params as { dataIndex?: number; value?: number }[])[0];
          const day = days[row?.dataIndex ?? 0];
          if (!day) return '';
          return `${escapeHtml(f.longDate(day.date))}<br/><b>${f.number(day.xp)} XP</b>`;
        },
      },
      xAxis: {
        type: 'category',
        data: days.map((day) => f.shortDate(day.date)),
        axisLabel: { hideOverlap: true },
      },
      yAxis: { type: 'value', axisLabel: { formatter: (v: number) => f.number(v) } },
      series: [
        {
          type: 'bar',
          data: days.map((day) => day.xp),
          barMaxWidth: 16,
          itemStyle: { color: withAlpha(c.accent, 0.85), borderRadius: [2, 2, 0, 0] },
        },
      ],
    }),
    [days, f],
  );
  return <Chart build={build} label={t('xp_chart.label')} height={height} />;
}
