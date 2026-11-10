import { lazy, useCallback, useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { buildShares, SHARE_DIMENSIONS, type ShareDimension } from '@/domain/stats/shares';
import { buildRadar } from '@/domain/stats/others';
import { Sparkles } from 'lucide-react';
import { Button } from '@/ui/Button';
import { NativeSelect } from '@/ui/Input';
import { aiEntries } from '../../ai/entries';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { EmptyState } from '@/ui/EmptyState';
import { useSetting, useSettingBinding } from '../../settings/hooks';
import { reportFailure } from '../../settings/components/reportFailure';
import { useStats } from '../hooks';
import { useBucketLabel } from '../format';
import type { StatsData } from '../load';
import { ChartCard } from './ChartCard';
import { KpiTiles } from './KpiTiles';
import { RangeBar } from './RangeBar';

const XpOverTimeChart = lazy(() =>
  import('./charts/XpCharts').then((m) => ({ default: m.XpOverTimeChart })),
);
const LevelProgressChart = lazy(() =>
  import('./charts/XpCharts').then((m) => ({ default: m.LevelProgressChart })),
);
const TasksCompletedChart = lazy(() =>
  import('./charts/TaskCharts').then((m) => ({ default: m.TasksCompletedChart })),
);
const HourMatrixChart = lazy(() =>
  import('./charts/TaskCharts').then((m) => ({ default: m.HourMatrixChart })),
);
const SharesChart = lazy(() =>
  import('./charts/BreakdownCharts').then((m) => ({ default: m.SharesChart })),
);
const HabitsConsistencyChart = lazy(() =>
  import('./charts/BreakdownCharts').then((m) => ({ default: m.HabitsConsistencyChart })),
);
const SkillRadarChart = lazy(() =>
  import('./charts/BreakdownCharts').then((m) => ({ default: m.SkillRadarChart })),
);
const GoalLinesChart = lazy(() =>
  import('./charts/TrendCharts').then((m) => ({ default: m.GoalLinesChart })),
);
const MoodChart = lazy(() =>
  import('./charts/TrendCharts').then((m) => ({ default: m.MoodChart })),
);
const CalendarHeatmap = lazy(() =>
  import('@/ui/charts/CalendarHeatmap').then((m) => ({ default: m.CalendarHeatmap })),
);

/** "+12 % к прошлому периоду" under a chart title, when a comparison exists. */
function useChange(): (current: number, previous: number | null, unit: string) => string | null {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  return useCallback(
    (current, previous, unit) => {
      const total = `${f.number(Math.round(current))} ${unit}`;
      if (previous === null) return total;
      if (previous === 0) return current === 0 ? total : `${total} · ${t('card.new')}`;
      const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
      const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
      return `${total} · ${t('kpi.delta_percent', { value: `${sign}${f.number(Math.abs(pct))}` })} ${t('card.vs_previous')}`;
    },
    [t, f],
  );
}

function Charts({ data }: { data: StatsData }): ReactElement {
  const { t } = useTranslation('stats');
  const f = useFormatters();
  const weekStart = useSetting('general.week_start');
  const dimension = useSettingBinding('stats.share_dimension');
  const radarTree = useSettingBinding('stats.radar_tree');
  const bucketLabel = useBucketLabel(data.granularity);
  const change = useChange();
  const { range } = data;

  const shares = useMemo(
    () =>
      buildShares(
        data.timeRows,
        dimension.value,
        (id) => {
          const names =
            dimension.value === 'goal'
              ? data.names.goals
              : dimension.value === 'area'
                ? data.names.areas
                : data.names.skills;
          return names.get(id) ?? t('charts.shares.deleted');
        },
        { other: t('charts.shares.other'), none: t(`charts.shares.none_${dimension.value}`) },
      ),
    [data, dimension.value, t],
  );

  const radar = useMemo(
    () =>
      buildRadar(
        data.radarSkills.filter(
          (skill) => radarTree.value === null || skill.treeId === radarTree.value,
        ),
      ),
    [data.radarSkills, radarTree.value],
  );

  const describeXp = useCallback((value: number) => `${f.number(value)} XP`, [f]);
  const hasXp = data.xp.series.length > 0;
  const hasTasks = data.tasks.planned.some((value) => value > 0) || data.tasks.totalDone > 0;
  const minutes = data.timeRows.reduce((sum, row) => sum + row.minutes, 0);

  return (
    <div className="mt-4 grid gap-4 xl:grid-cols-2">
      <ChartCard
        title={t('charts.xp.title')}
        subtitle={change(data.xp.total, data.previousXp, 'XP')}
        csv={data.xp.csv}
        range={range}
        empty={!hasXp}
        className="xl:col-span-2"
      >
        <XpOverTimeChart view={data.xp} />
      </ChartCard>

      <ChartCard
        title={t('charts.level.title')}
        subtitle={t('charts.level.subtitle')}
        csv={data.level.csv}
        range={range}
        empty={!hasXp}
      >
        <LevelProgressChart view={data.level} granularityLabel={bucketLabel} />
      </ChartCard>

      <ChartCard
        title={t('charts.tasks.title')}
        subtitle={change(data.tasks.totalDone, data.previousTasksDone, t('charts.tasks.unit'))}
        csv={data.tasks.csv}
        range={range}
        empty={!hasTasks}
      >
        <TasksCompletedChart view={data.tasks} />
      </ChartCard>

      <ChartCard
        title={t('charts.heatmap.title')}
        subtitle={t('charts.heatmap.subtitle')}
        csv={data.heatmap.csv}
        range={data.heatmap.range}
        empty={data.heatmap.max === 0}
        className="xl:col-span-2"
      >
        <CalendarHeatmap
          cells={data.heatmap.cells}
          from={data.heatmap.range.from}
          to={data.heatmap.range.to}
          weekStart={weekStart}
          describe={describeXp}
          label={t('charts.heatmap.title')}
        />
      </ChartCard>

      <ChartCard
        title={t('charts.shares.title')}
        subtitle={
          minutes > 0 ? t('charts.shares.subtitle', { time: f.duration(shares.total) }) : undefined
        }
        csv={shares.csv}
        range={range}
        empty={shares.total === 0}
        emptyHint={t('charts.shares.empty_hint')}
        controls={
          <SegmentedControl<ShareDimension>
            aria-label={t('charts.shares.group_by')}
            value={dimension.value}
            onValueChange={(next) => {
              dimension.set(next).catch(reportFailure('stats.share_dimension'));
            }}
            options={SHARE_DIMENSIONS.map((value) => ({
              value,
              label: t(`charts.shares.by_${value}`),
            }))}
          />
        }
      >
        <SharesChart view={shares} />
      </ChartCard>

      <ChartCard
        title={t('charts.hours.title')}
        subtitle={t('charts.hours.subtitle')}
        csv={data.hours.csv}
        range={range}
        empty={data.hours.max === 0}
      >
        <HourMatrixChart view={data.hours} />
      </ChartCard>

      <ChartCard
        title={t('charts.habits.title')}
        subtitle={t('charts.habits.subtitle')}
        csv={data.habits.csv}
        range={range}
        empty={data.habits.habits.length === 0}
        emptyHint={t('charts.habits.empty_hint')}
        className="xl:col-span-2"
      >
        <HabitsConsistencyChart view={data.habits} />
      </ChartCard>

      <ChartCard
        title={t('charts.radar.title')}
        subtitle={t('charts.radar.subtitle')}
        csv={radar.csv}
        range={range}
        empty={radar.skills.length < 3}
        emptyHint={t('charts.radar.empty_hint')}
        controls={
          data.trees.length > 1 ? (
            <NativeSelect
              aria-label={t('charts.radar.tree')}
              value={radarTree.value ?? ''}
              onChange={(event) => {
                radarTree.set(event.target.value || null).catch(reportFailure('stats.radar_tree'));
              }}
            >
              <option value="">{t('charts.radar.all_trees')}</option>
              {data.trees.map((tree) => (
                <option key={tree.id} value={tree.id}>
                  {tree.name}
                </option>
              ))}
            </NativeSelect>
          ) : undefined
        }
      >
        <SkillRadarChart view={radar} />
      </ChartCard>

      <ChartCard
        title={t('charts.goals.title')}
        subtitle={t('charts.goals.subtitle')}
        csv={data.goalLines.csv}
        range={range}
        empty={data.goalLines.lines.length === 0}
        emptyHint={t('charts.goals.empty_hint')}
      >
        <GoalLinesChart view={data.goalLines} granularity={data.granularity} />
      </ChartCard>

      <ChartCard
        title={t('charts.mood.title')}
        subtitle={
          data.mood.correlation === null
            ? t('charts.mood.subtitle')
            : t('charts.mood.correlation', {
                value: f.number(Math.round(data.mood.correlation * 100) / 100),
              })
        }
        csv={data.mood.csv}
        range={range}
        empty={
          !data.mood.mood.some((value) => value !== null) &&
          !data.mood.energy.some((value) => value !== null)
        }
        emptyHint={t('charts.mood.empty_hint')}
        className="xl:col-span-2"
      >
        <MoodChart view={data.mood} />
      </ChartCard>
    </div>
  );
}

/** The Stats screen: period selector, KPI tiles and ten charts (docs/features/stats-and-dashboard.md). */
export function StatsPage(): ReactElement {
  const { t } = useTranslation('stats');
  const { data, isError } = useStats();

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-[1400px]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 id="page-title" className="text-[24px] text-text">
          {t('title')}
        </h1>
        <Button
          variant="secondary"
          onClick={() => {
            void aiEntries.weeklySummary();
          }}
        >
          <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('weekly_ai')}
        </Button>
      </div>
      {data ? (
        <>
          <RangeBar range={data.range} today={data.today} />
          <div className="mt-4">
            <KpiTiles kpis={data.kpis} compared={data.previous !== null} />
          </div>
          {data.empty ? (
            <EmptyState title={t('empty.title')} hint={t('empty.hint')} />
          ) : (
            <Charts data={data} />
          )}
        </>
      ) : isError ? (
        <p className="py-8 text-[13px] text-danger">{t('card.failed')}</p>
      ) : (
        <div className="h-40 animate-pulse rounded-lg bg-bg-sunken" />
      )}
    </section>
  );
}
