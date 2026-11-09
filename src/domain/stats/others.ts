/**
 * The remaining charts: habit consistency, the skill radar, goal progress over time and mood
 * & energy.
 */
import { completionRate, weekdayRates, type RateOptions } from '../habits/stats';
import type { Habit, HabitLog } from '../habits/types';
import { addDays, type LogicalDate } from '../time';
import { bucketKeys } from './buckets';
import type { DateRange, Granularity } from './range';
import type {
  GoalLinesView,
  GoalSnapshotRow,
  HabitConsistencyView,
  MoodView,
  RadarView,
  ReviewRow,
} from './types';
import type { WeekStart } from '../time';

// ---- Habits -------------------------------------------------------------------------------------

export function buildHabitConsistency(
  habits: readonly Habit[],
  logsByHabit: ReadonlyMap<string, ReadonlyMap<LogicalDate, HabitLog>>,
  range: DateRange,
  options: RateOptions,
): HabitConsistencyView {
  const entries = habits
    .filter((habit) => habit.startDate <= range.to)
    .map((habit) => {
      const logs = logsByHabit.get(habit.id) ?? new Map<LogicalDate, HabitLog>();
      const rate = completionRate(habit, logs, range.from, range.to, options);
      const days = weekdayRates(habit, logs, range.from, range.to, options);
      return {
        id: habit.id,
        title: habit.title,
        color: habit.color,
        done: rate.done,
        scheduled: rate.scheduled,
        rate: rate.rate,
        weekdayRates: days.map((day) => day.rate),
      };
    })
    // Habits that were never due in the range say nothing about consistency.
    .filter((entry) => entry.scheduled > 0)
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0));
  return {
    habits: entries,
    csv: {
      name: 'habits-consistency',
      header: [
        'habit',
        'done',
        'scheduled',
        'rate_pct',
        'mon',
        'tue',
        'wed',
        'thu',
        'fri',
        'sat',
        'sun',
      ],
      rows: entries.map((entry) => [
        entry.title,
        entry.done,
        entry.scheduled,
        entry.rate === null ? null : Math.round(entry.rate * 1000) / 10,
        ...entry.weekdayRates.map((rate) => (rate === null ? null : Math.round(rate * 1000) / 10)),
      ]),
    },
  };
}

// ---- Skill radar --------------------------------------------------------------------------------

export const RADAR_MIN = 3;
export const RADAR_MAX = 8;

export function buildRadar(
  skills: readonly { id: string; name: string; level: number; maxLevel: number; xp: number }[],
  limit = RADAR_MAX,
): RadarView {
  const top = [...skills]
    .filter((skill) => skill.level > 0 || skill.xp > 0)
    .sort((a, b) => b.level - a.level || b.xp - a.xp || a.name.localeCompare(b.name, 'ru'))
    .slice(0, Math.min(RADAR_MAX, Math.max(RADAR_MIN, limit)));
  return {
    skills: top.map(({ id, name, level, maxLevel }) => ({ id, name, level, maxLevel })),
    max: Math.max(5, ...top.map((skill) => skill.maxLevel)),
    csv: {
      name: 'skill-levels',
      header: ['skill', 'level', 'max_level'],
      rows: top.map((skill) => [skill.name, skill.level, skill.maxLevel]),
    },
  };
}

// ---- Goal progress ------------------------------------------------------------------------------

export const MAX_GOAL_LINES = 8;

export interface GoalLineSource {
  goalId: string;
  title: string;
  color: string | null;
  /** Today's live progress 0..1, appended as the last point. */
  current: number;
}

/**
 * Progress % per goal over time from the daily snapshots written at day close, plus today's live
 * value. Days without a snapshot are gaps (`null`), so a goal that did not exist yet starts late.
 */
export function buildGoalLines(
  snapshots: readonly GoalSnapshotRow[],
  goals: readonly GoalLineSource[],
  range: DateRange,
  today: LogicalDate,
  granularity: Granularity,
  weekStart: WeekStart,
): GoalLinesView {
  const keys = bucketKeys(range, granularity, weekStart);
  const lastKey = keys.length - 1;
  const lines = goals.slice(0, MAX_GOAL_LINES).map((goal) => {
    const values: (number | null)[] = keys.map(() => null);
    for (const snapshot of snapshots) {
      const progress = snapshot.goals[goal.goalId];
      if (progress === undefined || snapshot.date < range.from || snapshot.date > range.to)
        continue;
      const position = keys.findLastIndex((key) => key <= snapshot.date);
      if (position >= 0) values[position] = Math.round(progress * 1000) / 10;
    }
    if (today >= range.from && today <= range.to && lastKey >= 0) {
      values[lastKey] = Math.round(goal.current * 1000) / 10;
    }
    return { goalId: goal.goalId, title: goal.title, color: goal.color, values };
  });
  return {
    keys,
    lines: lines.filter((line) => line.values.some((value) => value !== null)),
    csv: {
      name: 'goal-progress',
      header: ['period_start', ...lines.map((line) => line.title)],
      rows: keys.map((key, index) => [key, ...lines.map((line) => line.values[index] ?? null)]),
    },
  };
}

// ---- Mood & energy ------------------------------------------------------------------------------

/** Pearson's r; `null` for fewer than `minPairs` pairs or a constant series. */
export function pearson(xs: readonly number[], ys: readonly number[], minPairs = 5): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < minPairs) return null;
  const meanX = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanY = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = (xs[i] ?? 0) - meanX;
    const dy = (ys[i] ?? 0) - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX === 0 || varY === 0) return null;
  return cov / Math.sqrt(varX * varY);
}

export function buildMood(
  reviews: readonly ReviewRow[],
  doneByDate: ReadonlyMap<LogicalDate, number>,
  range: DateRange,
): MoodView {
  const byDate = new Map(reviews.map((review) => [review.date, review]));
  const keys: LogicalDate[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) keys.push(date);
  const mood = keys.map((key) => byDate.get(key)?.mood ?? null);
  const energy = keys.map((key) => byDate.get(key)?.energy ?? null);
  const tasksDone = keys.map((key) => doneByDate.get(key) ?? 0);
  const moods: number[] = [];
  const done: number[] = [];
  keys.forEach((_, index) => {
    const value = mood[index];
    if (value !== null && value !== undefined) {
      moods.push(value);
      done.push(tasksDone[index] ?? 0);
    }
  });
  return {
    keys,
    mood,
    energy,
    tasksDone,
    correlation: pearson(moods, done),
    csv: {
      name: 'mood-and-energy',
      header: ['date', 'mood', 'energy', 'tasks_done'],
      rows: keys
        .map((key, index) => [key, mood[index], energy[index], tasksDone[index]] as const)
        .filter((row) => row[1] !== null || row[2] !== null)
        .map((row) => [...row]),
    },
  };
}
