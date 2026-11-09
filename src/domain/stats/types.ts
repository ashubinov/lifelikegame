/**
 * Shapes shared by the stats queries (`statsRepo`), the pure builders in this folder and the
 * charts. "Raw" rows are what SQL returns after grouping; "views" are what the charts draw.
 */
import type { XpReason } from '../gamification/events';
import type { LogicalDate } from '../time';
import type { CsvTable } from './csv';
import type { DateRange, Granularity } from './range';

// ---- Raw rows -----------------------------------------------------------------------------------

export interface XpDayReasonRow {
  date: LogicalDate;
  reason: XpReason;
  total: number;
}

/** Tasks per logical date: done that day, still open and planned for it, carried on at its close. */
export interface TaskDayRow {
  date: LogicalDate;
  done: number;
  open: number;
  rolled: number;
}

export interface CompletionRow {
  /** ISO instant the task was finished. */
  completedAt: string;
  completedDate: LogicalDate;
}

/** A finished task (or a focus block) with the minutes it stands for. */
export interface TimeRow {
  goalId: string | null;
  areaId: string | null;
  minutes: number;
  /** Skills it trained and their weights. */
  skills: { id: string; weight: number }[];
}

export interface GoalSnapshotRow {
  date: LogicalDate;
  /** Goal id → progress 0..1. */
  goals: Record<string, number>;
}

export interface ReviewRow {
  date: LogicalDate;
  mood: number | null;
  energy: number | null;
}

export interface LevelUpRow {
  level: number;
  /** Logical date the level was reached. */
  date: LogicalDate;
  totalXp: number;
}

/** One period's headline numbers (the KPI tiles). */
export interface PeriodTotals {
  xp: number;
  tasksDone: number;
  planned: number;
  activeDays: number;
  focusMinutes: number;
  goalsCompleted: number;
  achievements: number;
}

// ---- Views --------------------------------------------------------------------------------------

export const XP_GROUPS = [
  'tasks',
  'habits',
  'goals',
  'achievements',
  'other',
  'penalties',
] as const;
export type XpGroup = (typeof XP_GROUPS)[number];

export interface Delta {
  /** Current minus previous. */
  abs: number;
  /** Relative change, `null` when the previous value was 0. */
  pct: number | null;
}

export type KpiId =
  | 'xp'
  | 'tasks_done'
  | 'completion_rate'
  | 'active_days'
  | 'streak'
  | 'focus_hours'
  | 'goals_completed'
  | 'achievements';

export interface Kpi {
  id: KpiId;
  value: number;
  previous: number | null;
  delta: Delta | null;
}

export interface XpStackView {
  granularity: Granularity;
  keys: LogicalDate[];
  series: { group: XpGroup; values: number[] }[];
  total: number;
  csv: CsvTable;
}

export interface LevelProgressView {
  points: { date: LogicalDate; total: number }[];
  thresholds: { level: number; xp: number }[];
  markers: LevelUpRow[];
  csv: CsvTable;
}

export interface TasksView {
  granularity: Granularity;
  keys: LogicalDate[];
  done: number[];
  planned: number[];
  /** `done / planned` per bucket, `null` where nothing was planned. */
  rate: (number | null)[];
  totalDone: number;
  csv: CsvTable;
}

export interface HeatmapView {
  range: DateRange;
  cells: [LogicalDate, number][];
  max: number;
  csv: CsvTable;
}

export interface HourMatrixView {
  /** Hour of day for each column, starting at the day-start hour. */
  hours: number[];
  /** ISO weekday (1 = Monday) for each row, in week-start order. */
  weekdays: number[];
  /** `[column, row, count]` for the non-empty cells. */
  cells: [number, number, number][];
  max: number;
  csv: CsvTable;
}

export interface SharesView {
  /** Largest first; the tail is merged into one `other` entry. */
  items: { id: string | null; name: string; minutes: number }[];
  total: number;
  csv: CsvTable;
}

export interface HabitConsistencyView {
  habits: {
    id: string;
    title: string;
    color: string | null;
    done: number;
    scheduled: number;
    rate: number | null;
    /** Completion by ISO weekday (index 0 = Monday), `null` where it was never scheduled. */
    weekdayRates: (number | null)[];
  }[];
  csv: CsvTable;
}

export interface RadarView {
  skills: { id: string; name: string; level: number; maxLevel: number }[];
  max: number;
  csv: CsvTable;
}

export interface GoalLinesView {
  keys: LogicalDate[];
  lines: { goalId: string; title: string; color: string | null; values: (number | null)[] }[];
  csv: CsvTable;
}

export interface MoodView {
  keys: LogicalDate[];
  mood: (number | null)[];
  energy: (number | null)[];
  tasksDone: number[];
  /** Pearson's r between mood and tasks done on the days that have both, `null` below 5 days. */
  correlation: number | null;
  csv: CsvTable;
}

export type { XpReason };
