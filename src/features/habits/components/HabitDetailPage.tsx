import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CalendarPlus,
  Pencil,
  Shield,
  Trash2,
} from 'lucide-react';
import { lazy, Suspense, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isCountable } from '@/domain/habits/types';
import { totalDone } from '@/domain/habits/stats';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { useFormatters } from '@/ui/useFormatters';
import { useGoalsSnapshot } from '../../goals/hooks';
import { useSetting } from '../../settings/hooks';
import { useToday } from '../../tasks/useToday';
import { habitActions } from '../actions';
import { useHabitView } from '../hooks';
import { useHabitsUi } from '../store';
import { ChartBoundary } from './ChartBoundary';
import { HabitFormDialog } from './HabitFormDialog';
import { HabitIcon } from './HabitIcon';
import { HabitLogDialog } from './HabitLogDialog';
import { HabitLogList } from './HabitLogList';
import { useScheduleLabel } from './useScheduleLabel';

// The charts (ECharts) are loaded only when a habit page is opened.
const Charts = {
  YearHeatmap: lazy(() => import('./HabitCharts').then((m) => ({ default: m.YearHeatmap }))),
  WeekdayBars: lazy(() => import('./HabitCharts').then((m) => ({ default: m.WeekdayBars }))),
  ValueChart: lazy(() => import('./HabitCharts').then((m) => ({ default: m.ValueChart }))),
};

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="border-b border-border py-5 last:border-b-0">
      <h2 className="mb-3 text-[12px] font-medium tracking-wider text-text-faint uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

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
    <div className="rounded-lg border border-border bg-bg-elevated px-4 py-3">
      <p className="text-[12px] text-text-muted">{label}</p>
      <p className="tabular mt-1 text-[22px] leading-none text-text">{value}</p>
      {hint ? <p className="mt-1.5 text-[11px] text-text-faint">{hint}</p> : null}
    </div>
  );
}

/** One habit: numbers, the year heatmap, weekday and value charts, and its log (habits.md). */
export function HabitDetailPage(): ReactElement {
  const { t } = useTranslation('habits');
  const f = useFormatters();
  const navigate = useNavigate();
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const partial = useSetting('habits.partial_keeps_streak');
  const difficultyBase = useSetting('xp.difficulty_base');
  // `/habits/<id>`: read the id from the location (the code-based route tree types params loosely).
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const habitId = pathname.split('/')[2] ?? '';
  const view = useHabitView(habitId);
  const goals = useGoalsSnapshot();
  const scheduleLabel = useScheduleLabel();
  const openEdit = useHabitsUi((state) => state.openEdit);
  const openLogDialog = useHabitsUi((state) => state.openLogDialog);

  if (view === undefined) return <div aria-busy="true" className="py-16" />;
  if (view === null) {
    return (
      <EmptyState
        title={t('detail.not_found_title')}
        hint={t('detail.not_found_hint')}
        action={
          <Link to="/habits">
            <Button variant="secondary">
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('detail.back')}
            </Button>
          </Link>
        }
      />
    );
  }

  const { habit, streak, rate30 } = view;
  const goal = habit.goalId ? goals?.goals.find((item) => item.id === habit.goalId) : undefined;
  const archived = habit.archivedAt !== null;
  const unit = t(`units.${streak.unit}`);

  return (
    <div>
      <nav className="mb-3 text-[12px] text-text-muted">
        <Link
          to="/habits"
          className="inline-flex items-center gap-1 hover:text-text hover:underline"
        >
          <ArrowLeft size={12} strokeWidth={1.75} aria-hidden="true" />
          {t('detail.back')}
        </Link>
      </nav>

      <header className="mb-5 flex flex-wrap items-start gap-3">
        <HabitIcon name={habit.icon} color={habit.color} size={40} />
        <div className="min-w-0">
          <h1 className="truncate text-[24px] text-text">{habit.title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-text-muted">
            <span>{scheduleLabel(habit.schedule)}</span>
            <Chip>{t(`kind.${habit.kind}`)}</Chip>
            {isCountable(habit.kind) ? (
              <Chip>{`${f.number(habit.targetValue)} ${t(`unit.${habit.kind}`)}`}</Chip>
            ) : null}
            <Chip tone="accent">
              {t('detail.xp_per_log', { xp: difficultyBase[habit.difficulty] })}
            </Chip>
            {goal ? (
              <Link to="/goals/$goalId" params={{ goalId: goal.id }}>
                <Chip tone="neutral" className="hover:text-accent">
                  {goal.title}
                </Chip>
              </Link>
            ) : null}
            {habit.reminderTime ? (
              <Chip>{t('detail.reminder', { time: f.clock(habit.reminderTime) })}</Chip>
            ) : null}
            {archived ? <Chip tone="warning">{t('detail.archived')}</Chip> : null}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!archived ? (
            <Button
              variant="primary"
              onClick={() => {
                openLogDialog(habit.id, today);
              }}
            >
              <CalendarPlus size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('detail.log_day')}
            </Button>
          ) : null}
          <Button
            onClick={() => {
              openEdit(habit.id);
            }}
          >
            <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('detail.edit')}
          </Button>
          <Button
            onClick={() => {
              void (archived ? habitActions.unarchive(habit.id) : habitActions.archive(habit.id));
            }}
          >
            {archived ? (
              <ArchiveRestore size={14} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Archive size={14} strokeWidth={1.75} aria-hidden="true" />
            )}
            {archived ? t('detail.unarchive') : t('detail.archive')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              void habitActions.remove(habit.id).then(() => navigate({ to: '/habits' }));
            }}
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('detail.delete')}
          </Button>
        </div>
      </header>

      {habit.description ? (
        <p className="mb-4 max-w-prose text-[13px] whitespace-pre-wrap text-text-muted">
          {habit.description}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile
          label={t('detail.streak')}
          value={
            <>
              {f.number(streak.current)} <span className="text-[12px] text-text-muted">{unit}</span>
            </>
          }
        />
        <Tile
          label={t('detail.best')}
          value={
            <>
              {f.number(streak.best)} <span className="text-[12px] text-text-muted">{unit}</span>
            </>
          }
        />
        <Tile
          label={t('detail.rate30')}
          value={rate30.rate === null ? '—' : `${String(Math.round(rate30.rate * 100))}%`}
          hint={
            rate30.scheduled > 0 ? `${String(rate30.done)}/${String(rate30.scheduled)}` : undefined
          }
        />
        <Tile label={t('detail.total')} value={f.number(totalDone(habit, view.logs, partial))} />
        <Tile
          label={t('detail.freezes')}
          value={
            <span className="inline-flex items-center gap-1.5">
              <Shield size={16} strokeWidth={1.75} className="text-info" aria-hidden="true" />
              {habit.freezeTokens}
            </span>
          }
          hint={t('detail.freezes_hint')}
        />
      </div>

      <Suspense fallback={<div aria-busy="true" className="h-40" />}>
        <Section title={t('detail.heatmap')}>
          <ChartBoundary message={t('detail.chart_failed')}>
            <Charts.YearHeatmap view={view} today={today} weekStart={weekStart} />
          </ChartBoundary>
        </Section>
        <div className={isCountable(habit.kind) ? 'grid gap-x-8 md:grid-cols-2' : ''}>
          <Section title={t('detail.weekday_chart')}>
            <ChartBoundary message={t('detail.chart_failed')}>
              <Charts.WeekdayBars view={view} today={today} weekStart={weekStart} />
            </ChartBoundary>
          </Section>
          {isCountable(habit.kind) ? (
            <Section title={t('detail.value_chart')}>
              <ChartBoundary message={t('detail.chart_failed')}>
                <Charts.ValueChart view={view} today={today} />
              </ChartBoundary>
            </Section>
          ) : null}
        </div>
      </Suspense>

      <Section title={t('detail.logs')}>
        <HabitLogList view={view} />
      </Section>

      <HabitFormDialog />
      <HabitLogDialog />
    </div>
  );
}
