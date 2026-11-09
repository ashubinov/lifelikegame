/**
 * Pure metric calculators over an `ActivitySnapshot` (docs/features/achievements.md "metrics").
 */
import { addDays, endOfWeek, startOfWeek, type LogicalDate } from '../time';
import type { MetricFilter, MetricWindow } from './dsl';
import type { MetricName } from './metrics';
import type { ActivitySnapshot, MetricContext, TaskFact } from './snapshot';

/** The inclusive date range a window covers, or `null` for "all time". */
export function windowRange(
  window: MetricWindow | undefined,
  ctx: MetricContext,
): { from: LogicalDate; to: LogicalDate } | null {
  if (!window) return null;
  if ('days' in window) return { from: addDays(ctx.today, -(window.days - 1)), to: ctx.today };
  switch (window.period) {
    case 'day':
      return { from: ctx.today, to: ctx.today };
    case 'week':
      return {
        from: startOfWeek(ctx.today, ctx.weekStart),
        to: endOfWeek(ctx.today, ctx.weekStart),
      };
    case 'month':
      return { from: `${ctx.today.slice(0, 8)}01`, to: `${ctx.today.slice(0, 8)}31` };
  }
}

function inRange(date: LogicalDate, range: { from: LogicalDate; to: LogicalDate } | null): boolean {
  return range === null || (date >= range.from && date <= range.to);
}

function taskMatches(task: TaskFact, filter: MetricFilter): boolean {
  if (filter.goalId !== undefined && task.goalId !== filter.goalId) return false;
  if (filter.areaId !== undefined && task.areaId !== filter.areaId) return false;
  if (filter.difficulty !== undefined && task.difficulty !== filter.difficulty) return false;
  if (filter.skillId !== undefined && !task.skillIds.includes(filter.skillId)) return false;
  if (filter.treeId !== undefined && !task.treeIds.includes(filter.treeId)) return false;
  if (filter.tag !== undefined && !task.tags.includes(filter.tag.toLocaleLowerCase())) {
    return false;
  }
  return true;
}

/**
 * Number of "comebacks": runs of at least 3 active days that start after a streak of at least 7
 * days was broken (docs/features/achievements.md, the `comeback` built-in).
 */
export function countComebacks(activeDays: ReadonlySet<LogicalDate>): number {
  const dates = [...activeDays].sort();
  const runs: number[] = [];
  let length = 0;
  let previous: LogicalDate | null = null;
  for (const date of dates) {
    if (previous !== null && addDays(previous, 1) === date) length += 1;
    else {
      if (length > 0) runs.push(length);
      length = 1;
    }
    previous = date;
  }
  if (length > 0) runs.push(length);

  let comebacks = 0;
  let brokeLongStreak = false;
  for (const run of runs) {
    if (brokeLongStreak && run >= 3) comebacks += 1;
    if (run >= 7) brokeLongStreak = true;
  }
  return comebacks;
}

/** Skills (and trees) that count as mastered. */
function masteredTreeIds(snapshot: ActivitySnapshot): string[] {
  const byTree = new Map<string, { total: number; mastered: number }>();
  for (const skill of snapshot.skills) {
    const entry = byTree.get(skill.treeId) ?? { total: 0, mastered: 0 };
    entry.total += 1;
    if (skill.mastered) entry.mastered += 1;
    byTree.set(skill.treeId, entry);
  }
  return [...byTree].filter(([, e]) => e.total > 0 && e.total === e.mastered).map(([id]) => id);
}

export function calculateMetric(
  metric: MetricName,
  filter: MetricFilter | undefined,
  window: MetricWindow | undefined,
  snapshot: ActivitySnapshot,
  ctx: MetricContext,
): number {
  const f = filter ?? {};
  const range = windowRange(window, ctx);
  const tasks = (keep: (task: TaskFact) => boolean): number =>
    snapshot.tasks.filter((t) => inRange(t.date, range) && taskMatches(t, f) && keep(t)).length;

  switch (metric) {
    case 'tasks_completed':
      return tasks(() => true);
    case 'tasks_completed_on_time':
      return tasks((t) => t.onTime);
    case 'tasks_completed_hard_plus':
      return tasks((t) => t.difficulty === 'hard' || t.difficulty === 'epic');
    case 'early_tasks':
      return tasks((t) => t.early);
    case 'late_tasks':
      return tasks((t) => t.late);
    case 'habit_logs_done':
      return snapshot.habitLogs.filter(
        (l) => inRange(l.date, range) && (f.habitId === undefined || l.habitId === f.habitId),
      ).length;
    case 'focus_minutes':
      return snapshot.focus
        .filter((s) => inRange(s.date, range))
        .reduce((sum, s) => sum + s.minutes, 0);
    case 'focus_sessions_completed':
      return snapshot.focus.filter((s) => s.completed && inRange(s.date, range)).length;
    case 'notes_created':
      return snapshot.notes.filter((n) => inRange(n.date, range)).length;
    case 'note_words_written':
      return snapshot.notes
        .filter((n) => inRange(n.date, range))
        .reduce((sum, n) => sum + n.words, 0);
    case 'reviews_done':
      return snapshot.reviews.filter(
        (r) => inRange(r.date, range) && (f.type === undefined || r.type === f.type),
      ).length;
    case 'goals_completed':
      return snapshot.goals.filter(
        (g) => inRange(g.date, range) && (f.areaId === undefined || g.areaId === f.areaId),
      ).length;
    case 'milestones_completed':
      return snapshot.milestones.filter(
        (m) => inRange(m.date, range) && (f.goalId === undefined || m.goalId === f.goalId),
      ).length;
    case 'xp_total':
      return Math.max(
        0,
        snapshot.xp.reduce((sum, x) => sum + x.amount, 0),
      );
    case 'xp_in_window':
      return Math.max(
        0,
        snapshot.xp.filter((x) => inRange(x.date, range)).reduce((sum, x) => sum + x.amount, 0),
      );
    case 'active_days':
      return [...snapshot.activeDays].filter((d) => inRange(d, range)).length;
    case 'perfect_days':
      return snapshot.plannedDays.filter(
        (d) => inRange(d.date, range) && d.total >= PERFECT_DAY_MIN_TASKS && d.done === d.total,
      ).length;
    case 'skills_leveled':
      return snapshot.skills
        .filter(
          (s) =>
            (f.skillId === undefined || s.id === f.skillId) &&
            (f.treeId === undefined || s.treeId === f.treeId),
        )
        .reduce((sum, s) => sum + s.level, 0);
    case 'skills_mastered':
      return snapshot.skills.filter(
        (s) => s.mastered && (f.treeId === undefined || s.treeId === f.treeId),
      ).length;
    case 'trees_completed':
      return masteredTreeIds(snapshot).length;
    case 'ai_proposals_applied':
      return snapshot.aiProposals.filter((p) => inRange(p.date, range)).length;
    case 'comebacks':
      return countComebacks(snapshot.activeDays);
  }
}

/** A "perfect day" needs at least this many planned tasks, all of them done. */
export const PERFECT_DAY_MIN_TASKS = 3;

/** Hours that make a finished task "early" (before 09:00) or "late" (from 23:00). */
export const EARLY_BEFORE_HOUR = 9;
export const LATE_FROM_HOUR = 23;

/** Classifies the local wall-clock hour of a completion. */
export function timeOfDayFlags(
  hour: number,
  dayStartHour: number,
): { early: boolean; late: boolean } {
  return {
    early: hour >= dayStartHour && hour < EARLY_BEFORE_HOUR,
    late: hour >= LATE_FROM_HOUR || hour < dayStartHour,
  };
}
