/**
 * The KPI tiles at the top of the Stats page and their change against the previous period.
 */
import type { Delta, Kpi, PeriodTotals } from './types';

/** Change from `previous` to `current`; `pct` is `null` when there was nothing to compare with. */
export function delta(current: number, previous: number): Delta {
  const abs = current - previous;
  return { abs, pct: previous === 0 ? null : abs / Math.abs(previous) };
}

/** Share of planned tasks that got done, 0..1 (0 when nothing was planned). */
export function completionRateOf(totals: Pick<PeriodTotals, 'tasksDone' | 'planned'>): number {
  return totals.planned > 0 ? Math.min(1, totals.tasksDone / totals.planned) : 0;
}

/**
 * Eight tiles. The streak is a state, not a sum over the period, so it has no previous value; the
 * completion rate changes in percentage points (`abs`), the others relatively.
 */
export function buildKpis(
  current: PeriodTotals,
  previous: PeriodTotals | null,
  currentStreak: number,
): Kpi[] {
  const tile = (id: Kpi['id'], value: number, before: number | null): Kpi => ({
    id,
    value,
    previous: before,
    delta: before === null ? null : delta(value, before),
  });
  const hours = (minutes: number): number => Math.round((minutes / 60) * 10) / 10;
  return [
    tile('xp', current.xp, previous?.xp ?? null),
    tile('tasks_done', current.tasksDone, previous?.tasksDone ?? null),
    tile(
      'completion_rate',
      completionRateOf(current),
      previous ? completionRateOf(previous) : null,
    ),
    tile('active_days', current.activeDays, previous?.activeDays ?? null),
    { id: 'streak', value: currentStreak, previous: null, delta: null },
    tile(
      'focus_hours',
      hours(current.focusMinutes),
      previous ? hours(previous.focusMinutes) : null,
    ),
    tile('goals_completed', current.goalsCompleted, previous?.goalsCompleted ?? null),
    tile('achievements', current.achievements, previous?.achievements ?? null),
  ];
}
