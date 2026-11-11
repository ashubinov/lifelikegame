/**
 * Penalty rules (docs/04-gamification.md §5). Pure: the DayRollover gathers the facts of the day
 * being closed and asks these functions what to take away.
 *
 *  - `soft` (default): nothing is ever taken.
 *  - `hard`: every rule below is on, with the configured percentages.
 *  - `custom`: each rule has its own toggle.
 *
 * All amounts returned here are positive numbers of XP to remove; the caller writes them as
 * negative ledger events and never lets the profile total drop below 0 (`capToBalance`).
 */
import { isScheduledOn, weekProgress } from '@/domain/habits/schedule';
import type { HabitCore, LogMap } from '@/domain/habits/types';
import type { Difficulty } from '@/domain/tasks/types';
import { diffDays, endOfWeek, type LogicalDate, type WeekStart } from '@/domain/time';

export type PenaltyMode = 'soft' | 'hard' | 'custom';

export interface PenaltyRules {
  overdue: { firstPct: number; dailyPct: number } | null;
  habitMiss: { pct: number } | null;
  decay: { afterDays: number; dailyPct: number } | null;
}

export interface PenaltySettings {
  'gamification.penalty_mode': PenaltyMode;
  'penalty.overdue_enabled': boolean;
  'penalty.overdue_first_pct': number;
  'penalty.overdue_daily_pct': number;
  'penalty.habit_miss_enabled': boolean;
  'penalty.habit_miss_pct': number;
  'skills.decay_enabled': boolean;
  'skills.decay_after_days': number;
  'skills.decay_daily_pct': number;
}

export const NO_PENALTIES: PenaltyRules = { overdue: null, habitMiss: null, decay: null };

/** Which penalties apply under the current settings. */
export function penaltyRules(settings: PenaltySettings): PenaltyRules {
  const mode = settings['gamification.penalty_mode'];
  if (mode === 'soft') return NO_PENALTIES;
  const all = mode === 'hard';
  return {
    overdue:
      all || settings['penalty.overdue_enabled']
        ? {
            firstPct: settings['penalty.overdue_first_pct'],
            dailyPct: settings['penalty.overdue_daily_pct'],
          }
        : null,
    habitMiss:
      all || settings['penalty.habit_miss_enabled']
        ? { pct: settings['penalty.habit_miss_pct'] }
        : null,
    decay:
      all || settings['skills.decay_enabled']
        ? {
            afterDays: settings['skills.decay_after_days'],
            dailyPct: settings['skills.decay_daily_pct'],
          }
        : null,
  };
}

export function hasAnyPenalty(rules: PenaltyRules): boolean {
  return rules.overdue !== null || rules.habitMiss !== null || rules.decay !== null;
}

/** The task's base XP: its override, or the base of its difficulty. */
export function taskBaseXp(
  task: { difficulty: Difficulty; xpOverride: number | null },
  bases: Readonly<Record<Difficulty, number>>,
): number {
  return task.xpOverride ?? bases[task.difficulty];
}

/**
 * The total overdue penalty a task should carry once `closedDate` is closed, as a share of its
 * base XP in percent: `firstPct` on the first closed day after the deadline, plus `dailyPct` for
 * every further day, never more than 100 %.
 */
export function overduePercent(
  dueDate: LogicalDate,
  closedDate: LogicalDate,
  rule: { firstPct: number; dailyPct: number },
): number {
  const daysLate = diffDays(dueDate, closedDate);
  if (daysLate < 1) return 0;
  return Math.min(100, rule.firstPct + (daysLate - 1) * rule.dailyPct);
}

/**
 * XP to take from an overdue task when `closedDate` is closed: the cumulative target minus what
 * was already taken (so catching up several days, or closing a day after the settings changed,
 * never takes more than the cap). 0 when nothing is due.
 */
export function overduePenalty(input: {
  baseXp: number;
  dueDate: LogicalDate;
  closedDate: LogicalDate;
  alreadyTaken: number;
  rule: { firstPct: number; dailyPct: number };
}): number {
  const target = Math.round(
    (input.baseXp * overduePercent(input.dueDate, input.closedDate, input.rule)) / 100,
  );
  return Math.max(0, target - Math.max(0, input.alreadyTaken));
}

/**
 * Occurrences of a habit the day `date` leaves missed (§5.2: scheduled, not logged, not frozen).
 * A skipped day is a log (a deliberate pass), so it costs nothing. A `times_per_week` habit is
 * judged once, on the last day of its week: every log short of the week's target is one miss.
 */
export function missedHabitOccurrences(
  habit: HabitCore,
  logs: LogMap,
  date: LogicalDate,
  weekStartDay: WeekStart,
  partialKeepsStreak: boolean,
): number {
  if (date < habit.startDate) return 0;
  if (habit.schedule.type === 'times_per_week') {
    if (date !== endOfWeek(date, weekStartDay)) return 0;
    const week = weekProgress(habit, logs, date, weekStartDay, partialKeepsStreak);
    if (!week || week.met) return 0;
    return Math.max(0, week.target - week.done);
  }
  if (!isScheduledOn(habit, date)) return 0;
  return logs.has(date) ? 0 : 1;
}

/** XP a missed habit occurrence costs: `pct` of the habit's base XP (per missed occurrence). */
export function habitMissPenalty(baseXp: number, pct: number, missed = 1): number {
  if (missed <= 0) return 0;
  return Math.max(0, Math.round((baseXp * pct) / 100) * missed);
}

/**
 * Skill decay for one closed day (§5.3): once a skill has gone `afterDays` days without XP it
 * loses `dailyPct` of the XP it holds inside its current level, and never drops below the start of
 * that level — skill levels never go down. Mastered skills do not decay.
 */
export function skillDecay(input: {
  lastXpDate: LogicalDate | null;
  closedDate: LogicalDate;
  xpIntoLevel: number;
  mastered: boolean;
  rule: { afterDays: number; dailyPct: number };
}): number {
  if (input.mastered || input.lastXpDate === null || input.xpIntoLevel <= 0) return 0;
  const idle = diffDays(input.lastXpDate, input.closedDate);
  if (idle < input.rule.afterDays) return 0;
  const amount = Math.round((input.xpIntoLevel * input.rule.dailyPct) / 100);
  return Math.min(input.xpIntoLevel, Math.max(0, amount));
}

/** Takes as much of `wanted` as the balance allows (penalties never push total XP below 0). */
export function capToBalance(wanted: number, balance: number): number {
  return Math.max(0, Math.min(wanted, Math.max(0, balance)));
}

export interface PenaltyTotals {
  overdue: { tasks: number; xp: number };
  habits: { habits: number; xp: number };
  decay: { skills: number; xp: number };
}

export const EMPTY_PENALTY_TOTALS: PenaltyTotals = {
  overdue: { tasks: 0, xp: 0 },
  habits: { habits: 0, xp: 0 },
  decay: { skills: 0, xp: 0 },
};
