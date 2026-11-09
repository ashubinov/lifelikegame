import { useCallback, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { OTHER_SHARE_ID } from '@/domain/stats/shares';
import type { HabitConsistencyView, RadarView, SharesView } from '@/domain/stats/types';
import { Chart } from '@/ui/charts/Chart';
import { escapeHtml } from '@/ui/charts/tooltip';
import { withAlpha, type ChartColors } from '@/ui/charts/useChartTheme';
import { useFormatters } from '@/ui/useFormatters';

/** The slices of a donut, from the token palette; "other" and "none" stay neutral. */
function slicePalette(c: ChartColors): string[] {
  return [c.accent, c.info, c.success, c.warning, c.epic, c.legendary, c.danger, c.muted, c.faint];
}

/** Where the minutes went: a donut of goals, areas or skills. */
export function SharesChart({ view }: { view: SharesView }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const build = useCallback(
    (c: ChartColors) => {
      const palette = slicePalette(c);
      let next = 0;
      return {
        tooltip: {
          trigger: 'item',
          formatter: (param: { name: string; value: number; percent: number }): string =>
            `${escapeHtml(param.name)}<br/><b>${escapeHtml(f.duration(param.value))}</b> · ${f.number(Math.round(param.percent))} %`,
        },
        legend: {
          orient: 'vertical',
          right: 0,
          top: 'middle',
          type: 'scroll',
          formatter: (name: string): string => (name.length > 26 ? `${name.slice(0, 25)}…` : name),
        },
        series: [
          {
            type: 'pie',
            radius: ['52%', '76%'],
            center: ['34%', '50%'],
            avoidLabelOverlap: true,
            label: { show: false },
            itemStyle: { borderColor: c.surface, borderWidth: 2, borderRadius: 4 },
            data: view.items.map((item) => ({
              name: item.name,
              value: item.minutes,
              itemStyle: {
                color:
                  item.id === null || item.id === OTHER_SHARE_ID
                    ? c.borderStrong
                    : (palette[next++ % palette.length] ?? c.accent),
              },
            })),
          },
        ],
      };
    },
    [view, f],
  );
  return <Chart build={build} label={t('charts.shares.title')} height={230} />;
}

/** Per-habit completion % (bars) next to a weekday × habit heatmap. */
export function HabitsConsistencyChart({ view }: { view: HabitConsistencyView }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const rows = view.habits;
  const height = Math.max(140, rows.length * 30 + 44);

  const bars = useCallback(
    (c: ChartColors) => ({
      grid: { left: 8, right: 44, top: 8, bottom: 8, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'none' },
        formatter: (params: unknown): string => {
          const index = (params as { dataIndex?: number }[])[0]?.dataIndex ?? 0;
          const row = rows[index];
          if (!row) return '';
          return `${escapeHtml(row.title)}<br/><b>${f.number(row.done)} / ${f.number(row.scheduled)}</b>`;
        },
      },
      xAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value} %' } },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rows.map((row) => row.title),
        axisLabel: {
          width: 110,
          overflow: 'truncate',
        },
      },
      series: [
        {
          type: 'bar',
          barWidth: 12,
          data: rows.map((row) => ({
            value: Math.round((row.rate ?? 0) * 100),
            itemStyle: { color: row.color ?? c.accent, borderRadius: 3 },
          })),
          label: { show: true, position: 'right', color: c.muted, formatter: '{c} %' },
          showBackground: true,
          backgroundStyle: { color: c.sunken, borderRadius: 3 },
        },
      ],
    }),
    [rows, f],
  );

  const matrix = useCallback(
    (c: ChartColors) => ({
      grid: { left: 8, right: 8, top: 8, bottom: 24, containLabel: true },
      tooltip: {
        formatter: (param: { value: [number, number, number | null] }): string => {
          const [x, y, rate] = param.value;
          const row = rows[y];
          return `${escapeHtml(row?.title ?? '')} · ${f.weekday(x + 1, 'long')}<br/><b>${rate === null ? '—' : `${f.number(rate)} %`}</b>`;
        },
      },
      xAxis: {
        type: 'category',
        data: Array.from({ length: 7 }, (_, index) => f.weekday(index + 1, 'short')),
        axisLine: { show: false },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rows.map(() => ''),
        axisLine: { show: false },
      },
      visualMap: {
        show: false,
        min: 0,
        max: 100,
        inRange: { color: [withAlpha(c.warning, 0.35), withAlpha(c.accent, 0.55), c.accent] },
        outOfRange: { color: c.sunken },
      },
      series: [
        {
          type: 'heatmap',
          data: rows.flatMap((row, y) =>
            row.weekdayRates.map((rate, x) =>
              rate === null
                ? { value: [x, y, null], itemStyle: { color: c.sunken } }
                : [x, y, Math.round(rate * 100)],
            ),
          ),
          itemStyle: { borderWidth: 2, borderColor: c.surface, borderRadius: 3 },
        },
      ],
    }),
    [rows, f],
  );

  return (
    <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
      <Chart build={bars} label={t('charts.habits.title')} height={height} />
      <Chart build={matrix} label={t('charts.habits.weekdays')} height={height} />
    </div>
  );
}

/** The strongest skills as a radar of their levels. */
export function SkillRadarChart({ view }: { view: RadarView }): ReactElement {
  const { t } = useTranslation('stats');
  const build = useCallback(
    (c: ChartColors) => ({
      tooltip: {
        formatter: (): string =>
          view.skills
            .map(
              (skill) =>
                `${escapeHtml(skill.name)}: <b>${String(skill.level)}</b> / ${String(skill.maxLevel)}`,
            )
            .join('<br/>'),
      },
      radar: {
        radius: '66%',
        indicator: view.skills.map((skill) => ({ name: skill.name, max: view.max })),
        axisName: { color: c.muted },
        splitLine: { lineStyle: { color: c.border } },
        splitArea: { show: false },
        axisLine: { lineStyle: { color: c.border } },
      },
      series: [
        {
          type: 'radar',
          data: [{ value: view.skills.map((skill) => skill.level), name: t('charts.radar.title') }],
          symbolSize: 5,
          lineStyle: { color: c.accent, width: 2 },
          itemStyle: { color: c.accent },
          areaStyle: { color: withAlpha(c.accent, 0.2) },
        },
      ],
    }),
    [view, t],
  );
  return <Chart build={build} label={t('charts.radar.title')} height={280} />;
}
