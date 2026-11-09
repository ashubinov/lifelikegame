/**
 * Loads the Stats page in a handful of queries and lets the pure builders in `domain/stats`
 * shape the result (docs/features/stats-and-dashboard.md). The numbers for the previous period
 * come from the same rows, so comparing never doubles the work.
 */
import type { Repositories } from '@/db/instance';
import { levelCurveFromSettings, skillCurveFromSettings } from '../gamification/rules';
import { buildActiveDays, loadActiveDays } from '../gamification/streakData';
import { computeStreak } from '@/domain/gamification/streak';
import type { Settings } from '@/domain/settings/schema';
import { addDays, getLogicalDate, logicalDayBounds, type LogicalDate } from '@/domain/time';
import { buildKpis } from '@/domain/stats/kpi';
import { buildGoalLines, buildHabitConsistency, buildMood } from '@/domain/stats/others';
import {
  granularityFor,
  previousRange,
  rangeDays,
  resolveRange,
  type DateRange,
  type Granularity,
} from '@/domain/stats/range';
import { buildHourMatrix, buildTasksView, plannedOf } from '@/domain/stats/tasks';
import type {
  GoalLinesView,
  HabitConsistencyView,
  HeatmapView,
  HourMatrixView,
  Kpi,
  LevelProgressView,
  MoodView,
  PeriodTotals,
  TaskDayRow,
  TasksView,
  TimeRow,
  XpStackView,
} from '@/domain/stats/types';
import { buildLevelProgress, buildXpHeatmap, buildXpStack } from '@/domain/stats/xp';
import { loadGoalsSnapshot } from '../goals/load';
import { loadSkillsSnapshot } from '../skills/load';

export interface RadarSkill {
  id: string;
  name: string;
  treeId: string;
  level: number;
  maxLevel: number;
  xp: number;
}

export interface StatsData {
  today: LogicalDate;
  range: DateRange;
  previous: DateRange | null;
  granularity: Granularity;
  /** Nothing has ever been recorded: the page shows its empty state. */
  empty: boolean;
  kpis: Kpi[];
  xp: XpStackView;
  /** XP of the previous period, for the delta next to the chart title. */
  previousXp: number | null;
  level: LevelProgressView;
  tasks: TasksView;
  previousTasksDone: number | null;
  heatmap: HeatmapView;
  hours: HourMatrixView;
  /** Raw rows for "time by goal / area / skill": the grouping is chosen on the page. */
  timeRows: TimeRow[];
  names: { goals: Map<string, string>; areas: Map<string, string>; skills: Map<string, string> };
  habits: HabitConsistencyView;
  radarSkills: RadarSkill[];
  trees: { id: string; name: string }[];
  goalLines: GoalLinesView;
  mood: MoodView;
}

export interface StatsContext {
  settings: Settings;
  today: LogicalDate;
  timeZone: string;
}

function inRange(date: LogicalDate, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

function sum<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

/** The instants that bound a stretch of logical days. */
function instants(
  range: DateRange,
  dayStart: number,
  timeZone: string,
): { start: string; end: string } {
  return {
    start: logicalDayBounds(range.from, dayStart, timeZone).start.toISOString(),
    end: logicalDayBounds(range.to, dayStart, timeZone).end.toISOString(),
  };
}

export async function loadStats(repos: Repositories, ctx: StatsContext): Promise<StatsData> {
  const { settings, today, timeZone } = ctx;
  const dayStart = settings['general.day_start_hour'];
  const weekStart = settings['general.week_start'];
  const spec = settings['stats.range'];

  const profile = await repos.profile.get();
  const first =
    (await repos.stats.firstActivityDate()) ??
    getLogicalDate(new Date(profile.createdAt), dayStart, timeZone);
  const range = resolveRange(spec, today, first);
  const previous = settings['stats.compare'] ? previousRange(range, spec) : null;
  const granularity = granularityFor(rangeDays(range));

  // One fetch covers the range, the previous period and the year the heatmap shows.
  const heatRange: DateRange = { from: addDays(range.to, -364), to: range.to };
  const wideFrom = [previous?.from, heatRange.from, range.from].reduce<LogicalDate>(
    (min, date) => (date !== undefined && date < min ? date : min),
    range.from,
  );
  const xpRows = await repos.stats.xpByDayReason(wideFrom, range.to);
  const taskRows = await repos.stats.taskDayRows(previous?.from ?? range.from, range.to);

  // ---- Headline numbers --------------------------------------------------------------------------
  const days = await loadActiveDays(repos, settings);
  const active = buildActiveDays(days.counts, days.frozen, settings['streak.min_actions']);
  const streak = computeStreak(active, today);

  const totalsFor = async (period: DateRange): Promise<PeriodTotals> => {
    const bounds = instants(period, dayStart, timeZone);
    const tasks = taskRows.filter((row) => inRange(row.date, period));
    return {
      xp: sum(
        xpRows.filter((row) => inRange(row.date, period)),
        (row) => row.total,
      ),
      tasksDone: sum(tasks, (row) => row.done),
      planned: sum(tasks, plannedOf),
      activeDays: [...active].filter((date) => inRange(date, period)).length,
      focusMinutes: await repos.stats.focusMinutes(bounds),
      goalsCompleted: await repos.stats.goalsCompleted(bounds),
      achievements: await repos.stats.achievementsUnlocked(bounds),
    };
  };
  const current = await totalsFor(range);
  const before = previous ? await totalsFor(previous) : null;
  const kpis = buildKpis(current, before, streak.current);

  // ---- Charts ------------------------------------------------------------------------------------
  const xp = buildXpStack(xpRows, range, granularity, weekStart);
  const startTotal = await repos.stats.xpTotalBefore(range.from);
  const history = await repos.xp.levelHistory();
  const levelUps = history.map((entry) => ({
    level: entry.level,
    date: getLogicalDate(new Date(entry.reachedAt), dayStart, timeZone),
    totalXp: entry.totalXpAt,
  }));
  const level = buildLevelProgress(
    xpRows,
    range,
    startTotal,
    levelCurveFromSettings(settings),
    levelUps,
    granularity,
    weekStart,
  );
  const tasks = buildTasksView(taskRows, range, granularity, weekStart);
  const heatmap = buildXpHeatmap(xpRows, heatRange);

  const completions = await repos.stats.completions(range.from, range.to);
  const hours = buildHourMatrix(completions, dayStart, timeZone, weekStart);

  const bounds = instants(range, dayStart, timeZone);
  const timeRows = await repos.stats.timeRows(range.from, range.to, bounds);

  const allHabits = await repos.habits.list({ includeArchived: true });
  const logs = await repos.habits.logsByHabit(
    allHabits.map((habit) => habit.id),
    range.from,
  );
  const habits = buildHabitConsistency(allHabits, logs, range, {
    today,
    weekStart,
    partialKeepsStreak: settings['habits.partial_keeps_streak'],
  });

  const skills = await loadSkillsSnapshot(repos, skillCurveFromSettings(settings));
  const radarSkills: RadarSkill[] = skills.skills.flatMap((skill) => {
    const status = skills.statuses.get(skill.id);
    if (!status || status.state === 'locked') return [];
    return [
      {
        id: skill.id,
        name: skill.name,
        treeId: skill.treeId,
        level: status.info.level,
        maxLevel: skill.maxLevel,
        xp: status.xp,
      },
    ];
  });

  const goals = await loadGoalsSnapshot(repos, { settings, today, timeZone });
  const snapshots = await repos.stats.goalSnapshots(range.from, range.to);
  const liveGoals = goals.goals
    .filter((goal) => goal.status === 'active')
    .sort((a, b) => b.priority - a.priority || a.sortOrder - b.sortOrder)
    .flatMap((goal) => {
      const view = goals.views.get(goal.id);
      return view
        ? [{ goalId: goal.id, title: goal.title, color: goal.color, current: view.progress }]
        : [];
    });
  const goalLines = buildGoalLines(snapshots, liveGoals, range, today, granularity, weekStart);

  const reviews = await repos.stats.reviews(range.from, range.to);
  const doneByDate = new Map<LogicalDate, number>(
    taskRows
      .filter((row) => inRange(row.date, range))
      .map((row: TaskDayRow) => [row.date, row.done]),
  );
  const mood = buildMood(reviews, doneByDate, range);

  const empty =
    xpRows.length === 0 &&
    taskRows.length === 0 &&
    days.counts.size === 0 &&
    history.length === 0 &&
    timeRows.length === 0;

  return {
    today,
    range,
    previous,
    granularity,
    empty,
    kpis,
    xp,
    previousXp: before?.xp ?? null,
    level,
    tasks,
    previousTasksDone: before?.tasksDone ?? null,
    heatmap,
    hours,
    timeRows,
    names: {
      goals: new Map(goals.goals.map((goal) => [goal.id, goal.title])),
      areas: new Map(goals.areas.map((area) => [area.id, area.name])),
      skills: new Map(skills.skills.map((skill) => [skill.id, skill.name])),
    },
    habits,
    radarSkills,
    trees: skills.trees.map((view) => ({ id: view.tree.id, name: view.tree.name })),
    goalLines,
    mood,
  };
}
