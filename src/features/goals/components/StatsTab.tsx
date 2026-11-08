import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { sumAmounts, weeklyBuckets } from '@/domain/goals/stats';
import type { Goal } from '@/domain/goals/types';
import type { LogicalDate } from '@/domain/time';
import { MiniBarChart, MiniLineChart } from '@/ui/MiniCharts';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../settings/hooks';
import { useGoalStats, useMetricLogs } from '../hooks';
import { Section } from './fields';

const WEEKS = 12;

function Stat({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="rounded-lg border border-border bg-bg-elevated px-3.5 py-3">
      <dt className="text-[12px] text-text-muted">{label}</dt>
      <dd className="tabular mt-1 text-[20px] text-text">{value}</dd>
    </div>
  );
}

/** XP and finished tasks per week, plus the metric history (goals.md "Stats"). */
export function StatsTab({ goal, today }: { goal: Goal; today: LogicalDate }): ReactElement {
  const { t } = useTranslation('goals');
  const f = useFormatters();
  const weekStart = useSetting('general.week_start');
  const stats = useGoalStats(goal.id);
  const logs = useMetricLogs(goal.id);

  const xp = stats?.xp ?? [];
  const done = stats?.done ?? [];
  const xpWeeks = weeklyBuckets(xp, today, WEEKS, weekStart);
  const doneWeeks = weeklyBuckets(done, today, WEEKS, weekStart);
  const label = (start: LogicalDate): string => f.patternDate(start);

  const metricPoints = logs.map((log) => ({ x: new Date(log.loggedAt).getTime(), y: log.value }));

  return (
    <div>
      <dl className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label={t('stats.xp_total')} value={`${f.number(sumAmounts(xp))} XP`} />
        <Stat label={t('stats.tasks_total')} value={f.number(sumAmounts(done))} />
        <Stat
          label={t('stats.active_days')}
          value={f.number(new Set([...xp, ...done].map((entry) => entry.date)).size)}
        />
      </dl>

      <Section title={t('stats.xp_weekly')}>
        <MiniBarChart
          label={t('stats.xp_weekly')}
          data={xpWeeks.map((week) => ({ label: label(week.start), value: week.value }))}
        />
      </Section>
      <Section title={t('stats.tasks_weekly')}>
        <MiniBarChart
          label={t('stats.tasks_weekly')}
          data={doneWeeks.map((week) => ({ label: label(week.start), value: week.value }))}
        />
      </Section>

      {goal.progressMode === 'metric' ? (
        <Section title={t('stats.metric')}>
          {metricPoints.length === 0 ? (
            <p className="text-[13px] text-text-muted">{t('stats.metric_empty')}</p>
          ) : (
            <MiniLineChart
              label={t('stats.metric')}
              points={metricPoints}
              reference={goal.metricTarget ?? undefined}
            />
          )}
        </Section>
      ) : null}
    </div>
  );
}
