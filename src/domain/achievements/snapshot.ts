/**
 * The activity snapshot: plain facts about what the user did, with logical dates already worked
 * out. The data layer builds it (only the sections the metrics in question need); the pure
 * calculators in `calculate.ts` turn it into numbers. Nothing here knows about SQL or the clock.
 */
import type { Difficulty } from '../tasks/types';
import type { LogicalDate, WeekStart } from '../time';

export interface TaskFact {
  /** Logical date the task was finished on. */
  date: LogicalDate;
  onTime: boolean;
  difficulty: Difficulty;
  /** Finished between the day start and 09:00 local time. */
  early: boolean;
  /** Finished from 23:00 until the day start. */
  late: boolean;
  goalId: string | null;
  areaId: string | null;
  skillIds: readonly string[];
  treeIds: readonly string[];
  /** Lower-cased tag names. */
  tags: readonly string[];
}

export interface PlannedDay {
  date: LogicalDate;
  /** Top-level tasks planned for the day that were not cancelled. */
  total: number;
  done: number;
}

export interface HabitLogFact {
  habitId: string;
  date: LogicalDate;
}

export interface GoalFact {
  id: string;
  date: LogicalDate;
  areaId: string | null;
  size: string;
}

export interface MilestoneFact {
  id: string;
  goalId: string;
  date: LogicalDate;
}

export interface XpFact {
  date: LogicalDate;
  amount: number;
}

export interface SkillFact {
  id: string;
  treeId: string;
  /** The level other skills see (0 while locked). */
  level: number;
  mastered: boolean;
}

export interface FocusFact {
  date: LogicalDate;
  minutes: number;
  completed: boolean;
}

export interface NoteFact {
  date: LogicalDate;
  words: number;
}

export interface ReviewFact {
  date: LogicalDate;
  type: string;
}

export interface ActivitySnapshot {
  tasks: readonly TaskFact[];
  plannedDays: readonly PlannedDay[];
  habitLogs: readonly HabitLogFact[];
  goals: readonly GoalFact[];
  milestones: readonly MilestoneFact[];
  xp: readonly XpFact[];
  /** Days that count towards the global streak (tasks, habits, freezes). */
  activeDays: ReadonlySet<LogicalDate>;
  skills: readonly SkillFact[];
  focus: readonly FocusFact[];
  notes: readonly NoteFact[];
  reviews: readonly ReviewFact[];
  aiProposals: readonly { date: LogicalDate }[];
}

export function emptySnapshot(): ActivitySnapshot {
  return {
    tasks: [],
    plannedDays: [],
    habitLogs: [],
    goals: [],
    milestones: [],
    xp: [],
    activeDays: new Set(),
    skills: [],
    focus: [],
    notes: [],
    reviews: [],
    aiProposals: [],
  };
}

/** What a calculation needs to know about "now". */
export interface MetricContext {
  today: LogicalDate;
  weekStart: WeekStart;
}
