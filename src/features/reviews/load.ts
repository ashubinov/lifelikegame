/**
 * The auto summary of a review period (docs/features/reviews-journal-focus.md): tasks done and
 * planned, XP, habits, achievements, level-ups, milestones and goals finished, goal progress
 * deltas, focus minutes, and — for a day — the tasks still open.
 */
import type { TxRepositories } from '@/db/instance';
import type { Achievement } from '@/domain/achievements/types';
import { isScheduledOn } from '@/domain/habits/schedule';
import { periodDates, type ReviewPeriod } from '@/domain/reviews/periods';
import type { Task } from '@/domain/tasks/types';
import { addDays, logicalDayBounds, type LogicalDate } from '@/domain/time';

export type HabitCell = 'done' | 'partial' | 'skipped' | 'frozen' | 'missed' | 'none';

interface HabitLogLike {
  status: 'done' | 'partial' | 'skipped' | 'frozen';
}

export interface ReviewSummary {
  period: ReviewPeriod;
  days: LogicalDate[];
  tasksDone: number;
  tasksPlanned: number;
  xp: number;
  habitsDone: number;
  habitsDue: number;
  focusMinutes: number;
  xpByDay: { date: LogicalDate; xp: number }[];
  tasksByDay: { date: LogicalDate; done: number }[];
  habitGrid: { habitId: string; title: string; color: string | null; cells: HabitCell[] }[];
  goalDeltas: { goalId: string; title: string; from: number; to: number }[];
  achievements: Pick<Achievement, 'id' | 'title' | 'rarity' | 'key' | 'source' | 'description'>[];
  levelUps: number[];
  milestones: { goalId: string; title: string }[];
  goalsCompleted: { goalId: string; title: string }[];
  /** Daily reviews only: top-level tasks planned for the day (or earlier) and still open. */
  unfinished: Task[];
}

type SummaryRepos = Pick<
  TxRepositories,
  'tasks' | 'habits' | 'stats' | 'achievements' | 'xp' | 'activity' | 'goals'
>;

export async function loadReviewSummary(
  r: SummaryRepos,
  period: ReviewPeriod,
  options: { dayStartHour: number; timeZone: string },
): Promise<ReviewSummary> {
  const days = periodDates(period);
  const { start } = logicalDayBounds(period.start, options.dayStartHour, options.timeZone);
  const { end } = logicalDayBounds(period.end, options.dayStartHour, options.timeZone);
  const inRange = (iso: string | null): boolean => {
    if (iso === null) return false;
    const ms = Date.parse(iso);
    return ms >= start.getTime() && ms < end.getTime();
  };

  // One statement at a time (see docs/decisions.md on connection affinity).
  const xpRows = await r.stats.xpByDayReason(period.start, period.end);
  const taskRows = await r.stats.taskDayRows(period.start, period.end);
  const planned = await r.tasks.listScheduledBetween(period.start, period.end, {
    includeDone: true,
  });
  const habits = (await r.habits.list()).filter((habit) => habit.startDate <= period.end);
  const logs = await r.habits.logsByHabit(
    habits.map((habit) => habit.id),
    period.start,
  );
  const focusMinutes = await r.stats.focusMinutes({
    start: start.toISOString(),
    end: end.toISOString(),
  });
  const achievements = (await r.achievements.list()).filter((a) => inRange(a.unlockedAt));
  const levelUps = (await r.xp.levelHistory())
    .filter((entry) => inRange(entry.reachedAt))
    .map((entry) => entry.level);
  const finished = await r.activity.listBetween(
    ['milestone.completed', 'goal.completed'],
    period.start,
    period.end,
  );
  const snapshots = await r.stats.goalSnapshots(addDays(period.start, -1), period.end);

  const xpMap = new Map<LogicalDate, number>();
  for (const row of xpRows) xpMap.set(row.date, (xpMap.get(row.date) ?? 0) + row.total);
  const doneMap = new Map(taskRows.map((row) => [row.date, row.done]));

  let habitsDone = 0;
  let habitsDue = 0;
  const habitGrid = habits.map((habit) => {
    const byDate = logs.get(habit.id) ?? new Map<LogicalDate, HabitLogLike>();
    const cells = days.map((date): HabitCell => {
      const log = byDate.get(date);
      if (log) {
        if (log.status === 'done') habitsDone += 1;
        return log.status;
      }
      if (habit.schedule.type !== 'times_per_week' && isScheduledOn(habit, date)) {
        habitsDue += 1;
        return 'missed';
      }
      return 'none';
    });
    for (const date of days) {
      const log = byDate.get(date);
      if (log && habit.schedule.type !== 'times_per_week' && isScheduledOn(habit, date)) {
        habitsDue += 1;
      }
    }
    return { habitId: habit.id, title: habit.title, color: habit.color, cells };
  });

  const goalTitle = new Map<string, string>();
  const titleOf = async (goalId: string): Promise<string> => {
    const known = goalTitle.get(goalId);
    if (known !== undefined) return known;
    const title = (await r.goals.get(goalId))?.title ?? '';
    goalTitle.set(goalId, title);
    return title;
  };

  const milestones: ReviewSummary['milestones'] = [];
  const goalsCompleted: ReviewSummary['goalsCompleted'] = [];
  for (const entry of finished) {
    const goalId = typeof entry.payload.goalId === 'string' ? entry.payload.goalId : null;
    if (!goalId) continue;
    if (entry.type === 'goal.completed') {
      goalsCompleted.push({ goalId, title: await titleOf(goalId) });
    } else {
      const milestoneId =
        typeof entry.payload.milestoneId === 'string' ? entry.payload.milestoneId : null;
      const milestone = milestoneId ? await r.goals.getMilestone(milestoneId) : undefined;
      milestones.push({ goalId, title: milestone?.title ?? (await titleOf(goalId)) });
    }
  }

  const goalDeltas: ReviewSummary['goalDeltas'] = [];
  const first = snapshots.at(0);
  const last = snapshots.at(-1);
  if (first && last && first !== last) {
    for (const [goalId, to] of Object.entries(last.goals)) {
      const from = first.goals[goalId] ?? 0;
      if (Math.abs(to - from) < 0.005) continue;
      const title = await titleOf(goalId);
      if (title) goalDeltas.push({ goalId, title, from, to });
    }
    goalDeltas.sort((a, b) => b.to - b.from - (a.to - a.from));
  }

  const unfinished =
    period.type === 'daily'
      ? (await r.tasks.listRollable(period.start)).filter((task) => task.parentTaskId === null)
      : [];

  return {
    period,
    days,
    tasksDone: taskRows.reduce((sum, row) => sum + row.done, 0),
    tasksPlanned: planned.filter((task) => task.parentTaskId === null).length,
    xp: [...xpMap.values()].reduce((sum, value) => sum + value, 0),
    habitsDone,
    habitsDue,
    focusMinutes,
    xpByDay: days.map((date) => ({ date, xp: xpMap.get(date) ?? 0 })),
    tasksByDay: days.map((date) => ({ date, done: doneMap.get(date) ?? 0 })),
    habitGrid,
    goalDeltas,
    achievements: achievements.map((a) => ({
      id: a.id,
      title: a.title,
      rarity: a.rarity,
      key: a.key,
      source: a.source,
      description: a.description,
    })),
    levelUps,
    milestones,
    goalsCompleted,
    unfinished,
  };
}
