import { useCallback, type ReactElement } from 'react';
import type { WeekStart } from '@/domain/time';
import { useFormatters } from '@/ui/useFormatters';
import { heatLevel, heatThresholds } from '@/domain/stats/xp';
import { Chart } from './Chart';
import { escapeHtml } from './tooltip';
import { withAlpha, type ChartColors } from './useChartTheme';

interface CalendarHeatmapProps {
  /** `[YYYY-MM-DD, value]` for every day of the range. */
  cells: readonly [string, number][];
  from: string;
  to: string;
  weekStart: WeekStart;
  /** Tooltip text for a day: "12 XP". */
  describe: (value: number) => string;
  label: string;
  height?: number;
}

const FIRST_DAY: Record<WeekStart, number> = { sunday: 0, monday: 1, saturday: 6 };

/** A GitHub-style year of squares, five shades of the accent, drawn only from design tokens. */
export function CalendarHeatmap({
  cells,
  from,
  to,
  weekStart,
  describe,
  label,
  height = 168,
}: CalendarHeatmapProps): ReactElement {
  const f = useFormatters();
  const build = useCallback(
    (c: ChartColors) => {
      const thresholds = heatThresholds(cells.map(([, value]) => value));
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
        tooltip: {
          formatter: (param: { value: [string, number, number] }): string =>
            `${escapeHtml(f.longDate(param.value[0]))}<br/><b>${escapeHtml(describe(param.value[2]))}</b>`,
        },
        visualMap: {
          show: false,
          type: 'piecewise',
          dimension: 1,
          pieces: [
            { value: 0, color: c.sunken },
            { value: 1, color: withAlpha(c.accent, 0.3) },
            { value: 2, color: withAlpha(c.accent, 0.55) },
            { value: 3, color: withAlpha(c.accent, 0.8) },
            { value: 4, color: c.accent },
          ],
        },
        calendar: {
          top: 22,
          left: 34,
          right: 8,
          bottom: 4,
          cellSize: ['auto', 14],
          range: [from, to],
          orient: 'horizontal',
          firstDay: FIRST_DAY[weekStart],
          splitLine: { show: false },
          itemStyle: { borderWidth: 2, borderColor: c.surface, color: c.sunken },
          yearLabel: { show: false },
          monthLabel: { nameMap: months, color: c.faint, fontSize: 11 },
          dayLabel: {
            nameMap: weekdays,
            color: c.faint,
            fontSize: 11,
            firstDay: FIRST_DAY[weekStart],
          },
        },
        series: [
          {
            type: 'heatmap',
            coordinateSystem: 'calendar',
            data: cells.map(([date, value]) => [date, heatLevel(value, thresholds), value]),
          },
        ],
      };
    },
    [cells, from, to, weekStart, describe, f],
  );
  return <Chart build={build} label={label} height={height} />;
}
