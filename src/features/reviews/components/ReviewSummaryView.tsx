import { Award, Flag, Sparkles, Trophy } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { MiniBarChart } from '@/ui/MiniCharts';
import { useFormatters } from '@/ui/useFormatters';
import { useAchievementText } from '../../achievements/hooks';
import type { HabitCell, ReviewSummary } from '../load';

function Tile({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}): ReactElement {
  return (
    <div className="rounded-lg border border-border bg-bg-elevated px-3 py-2.5">
      <div className="text-[12px] text-text-muted">{label}</div>
      <div className="tabular mt-0.5 text-[18px] text-text">{value}</div>
      {hint ? <div className="text-[11px] text-text-faint">{hint}</div> : null}
    </div>
  );
}

const CELL_CLASS: Record<HabitCell, string> = {
  done: 'bg-accent',
  partial: 'bg-accent/50',
  frozen: 'bg-info/60',
  skipped: 'bg-border-strong',
  missed: 'border border-danger/50',
  none: 'bg-bg-hover',
};

/** The auto summary at the top of a review (tiles, and for a week / month the small charts). */
export function ReviewSummaryView({ summary }: { summary: ReviewSummary }): ReactElement {
  const { t } = useTranslation('journal');
  const f = useFormatters();
  const text = useAchievementText();
  const daily = summary.period.type === 'daily';
  const highlights =
    summary.achievements.length +
    summary.levelUps.length +
    summary.milestones.length +
    summary.goalsCompleted.length;

  return (
    <section aria-label={t('summary.title')} className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile
          label={t('summary.tasks')}
          value={t('summary.tasks_value', {
            done: summary.tasksDone,
            planned: summary.tasksPlanned,
          })}
        />
        <Tile label={t('summary.xp')} value={f.number(summary.xp)} />
        <Tile
          label={t('summary.habits')}
          value={f.number(summary.habitsDone)}
          hint={
            summary.habitsDue > 0
              ? t('summary.habits_due', { count: summary.habitsDue })
              : undefined
          }
        />
        <Tile label={t('summary.focus')} value={f.duration(summary.focusMinutes)} />
      </div>

      {!daily ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="mb-1 text-[12px] text-text-muted">{t('summary.xp_by_day')}</h3>
            <MiniBarChart
              label={t('summary.xp_by_day')}
              data={summary.xpByDay.map((d) => ({
                label: f.shortDate(d.date),
                value: Math.max(0, d.xp),
              }))}
            />
          </div>
          <div>
            <h3 className="mb-1 text-[12px] text-text-muted">{t('summary.tasks_by_day')}</h3>
            <MiniBarChart
              label={t('summary.tasks_by_day')}
              data={summary.tasksByDay.map((d) => ({ label: f.shortDate(d.date), value: d.done }))}
            />
          </div>
        </div>
      ) : null}

      {!daily && summary.habitGrid.length > 0 ? (
        <div>
          <h3 className="mb-1.5 text-[12px] text-text-muted">{t('summary.habit_grid')}</h3>
          <div className="space-y-1">
            {summary.habitGrid.map((row) => (
              <div key={row.habitId} className="flex items-center gap-2">
                <span className="w-36 truncate text-[12px] text-text">{row.title}</span>
                <div className="flex flex-wrap gap-[3px]" role="img" aria-label={row.title}>
                  {row.cells.map((cell, index) => (
                    <span
                      key={summary.days[index]}
                      title={`${f.shortDate(summary.days[index] ?? '')}: ${t(`summary.cell.${cell}`)}`}
                      className={cn('h-3 w-3 rounded-[3px]', CELL_CLASS[cell])}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!daily && summary.goalDeltas.length > 0 ? (
        <div>
          <h3 className="mb-1.5 text-[12px] text-text-muted">{t('summary.goal_deltas')}</h3>
          <ul className="space-y-1 text-[13px]">
            {summary.goalDeltas.slice(0, 6).map((goal) => (
              <li key={goal.goalId} className="flex items-center justify-between gap-3">
                <span className="truncate text-text">{goal.title}</span>
                <span
                  className={cn('tabular', goal.to >= goal.from ? 'text-success' : 'text-danger')}
                >
                  {Math.round(goal.from * 100)}% → {Math.round(goal.to * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {highlights > 0 ? (
        <div>
          <h3 className="mb-1.5 text-[12px] text-text-muted">{t('summary.highlights')}</h3>
          <ul className="flex flex-wrap gap-1.5 text-[12px]">
            {summary.levelUps.map((level) => (
              <li
                key={`lv-${String(level)}`}
                className="flex items-center gap-1 rounded-md bg-accent-soft px-2 py-1 text-accent"
              >
                <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />
                {t('summary.level', { level })}
              </li>
            ))}
            {summary.achievements.map((a) => (
              <li
                key={a.id}
                className="flex items-center gap-1 rounded-md bg-bg-hover px-2 py-1 text-text"
              >
                <Trophy size={12} strokeWidth={1.75} aria-hidden="true" />
                {text.title(a)}
              </li>
            ))}
            {summary.goalsCompleted.map((g, index) => (
              <li
                key={`g-${g.goalId}-${String(index)}`}
                className="flex items-center gap-1 rounded-md bg-success-soft px-2 py-1 text-success"
              >
                <Award size={12} strokeWidth={1.75} aria-hidden="true" />
                {g.title}
              </li>
            ))}
            {summary.milestones.map((m, index) => (
              <li
                key={`m-${m.goalId}-${String(index)}`}
                className="flex items-center gap-1 rounded-md bg-bg-hover px-2 py-1 text-text"
              >
                <Flag size={12} strokeWidth={1.75} aria-hidden="true" />
                {m.title}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
