import { lazy, Suspense, useCallback, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ChartErrorBoundary } from '@/ui/charts/Chart';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../../settings/hooks';
import { useActivityDays, useWidgetSettings, useXpDays } from '../../hooks';
import { SettingsRow, WidgetLoading } from './parts';

// ECharts is heavy and the dashboard is the first screen: the charts load after it is on screen.
const XpDaysChart = lazy(() => import('./XpDaysChart'));
const CalendarHeatmap = lazy(() =>
  import('@/ui/charts/CalendarHeatmap').then((m) => ({ default: m.CalendarHeatmap })),
);

/** XP per day for the last N days (bars). */
export function XpChartWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const [settings] = useWidgetSettings('xp_chart');
  const days = useXpDays(settings.days);
  if (!days) return <WidgetLoading />;
  const total = days.reduce((sum, day) => sum + day.xp, 0);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="tabular text-[12px] text-text-faint">
        {t('xp_chart.summary', { days: settings.days, xp: f.number(total) })}
      </p>
      <ChartErrorBoundary message={t('chart_failed')}>
        <Suspense fallback={<WidgetLoading />}>
          <XpDaysChart days={days} height={200} />
        </Suspense>
      </ChartErrorBoundary>
    </div>
  );
}

export function XpChartSettings(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [settings, update] = useWidgetSettings('xp_chart');
  return (
    <SettingsRow label={t('xp_chart.settings.days')}>
      <SegmentedControl
        aria-label={t('xp_chart.settings.days')}
        value={String(settings.days)}
        onValueChange={(value) => {
          update({ days: Number(value) as 14 | 30 | 60 | 90 });
        }}
        options={[14, 30, 60, 90].map((n) => ({ value: String(n), label: String(n) }))}
      />
    </SettingsRow>
  );
}

/** A year of active days, one square per day. */
export function ActivityHeatmapWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const weekStart = useSetting('general.week_start');
  const activity = useActivityDays();
  const describe = useCallback(
    (value: number) => t('activity_heatmap.actions', { count: value }),
    [t],
  );
  const first = activity?.cells[0]?.[0];
  const last = activity?.cells.at(-1)?.[0];
  if (!activity || first === undefined || last === undefined) return <WidgetLoading />;
  return (
    <ChartErrorBoundary message={t('chart_failed')}>
      <Suspense fallback={<WidgetLoading />}>
        <CalendarHeatmap
          cells={activity.cells}
          from={first}
          to={last}
          weekStart={weekStart}
          describe={describe}
          label={t('activity_heatmap.label')}
          height={160}
        />
      </Suspense>
    </ChartErrorBoundary>
  );
}
