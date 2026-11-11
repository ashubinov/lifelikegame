/**
 * Applies the penalty rules of docs/04-gamification.md §5 when a day is closed. Runs inside the
 * DayRollover's transaction for that day, after the habits' freezes were spent (a frozen
 * occurrence is never a miss).
 *
 * Ledger shapes:
 *  - overdue task: `reason = penalty_overdue`, `source_type = task_penalty`, `source_id` = task id
 *    (not `task`: un-checking a task reverts its `task` events, and must not erase a penalty);
 *  - missed habit: `reason = penalty_habit_miss`, `source_type = habit_penalty`,
 *    `source_id = <habitId>@<date>` (backfilling that day later takes it back);
 *  - skill decay: `reason = skill_decay`, `counts_for_profile = 0`, `source_type = skill_decay`.
 *
 * Profile penalties never push the total below 0.
 */
import type { TxRepositories } from '@/db/instance';
import {
  EMPTY_PENALTY_TOTALS,
  capToBalance,
  habitMissPenalty,
  missedHabitOccurrences,
  overduePenalty,
  penaltyRules,
  skillDecay,
  taskBaseXp,
  type PenaltyTotals,
} from '@/domain/gamification/penalties';
import type { LogCore } from '@/domain/habits/types';
import type { Settings } from '@/domain/settings/schema';
import { skillLevelInfo } from '@/domain/skills/levels';
import type { LogicalDate } from '@/domain/time';
import { skillCurveFromSettings } from './rules';

export const TASK_PENALTY_SOURCE = 'task_penalty';
export const HABIT_PENALTY_SOURCE = 'habit_penalty';
export const SKILL_DECAY_SOURCE = 'skill_decay';

export function habitPenaltySourceId(habitId: string, date: LogicalDate): string {
  return `${habitId}@${date}`;
}

type PenaltyRepos = Pick<TxRepositories, 'tasks' | 'habits' | 'skills' | 'xp'>;

export async function applyDayPenalties(
  r: PenaltyRepos,
  date: LogicalDate,
  settings: Settings,
): Promise<PenaltyTotals> {
  const rules = penaltyRules(settings);
  const totals: PenaltyTotals = structuredClone(EMPTY_PENALTY_TOTALS);
  if (!rules.overdue && !rules.habitMiss && !rules.decay) return totals;

  let balance = await r.xp.totalProfileXp();
  const bases = settings['xp.difficulty_base'];

  // 1. Overdue tasks.
  if (rules.overdue) {
    const overdue = await r.tasks.listOverdueOpen(date);
    const taken = await r.xp.profileXpBySource(
      TASK_PENALTY_SOURCE,
      overdue.map((task) => task.id),
    );
    for (const task of overdue) {
      if (task.dueDate === null) continue;
      const wanted = overduePenalty({
        baseXp: taskBaseXp(task, bases),
        dueDate: task.dueDate,
        closedDate: date,
        alreadyTaken: -(taken.get(task.id) ?? 0),
        rule: rules.overdue,
      });
      const amount = capToBalance(wanted, balance);
      if (amount <= 0) continue;
      await r.xp.insert({
        amount: -amount,
        reason: 'penalty_overdue',
        sourceType: TASK_PENALTY_SOURCE,
        sourceId: task.id,
        logicalDate: date,
        meta: { dueDate: task.dueDate, title: task.title },
      });
      balance -= amount;
      totals.overdue.tasks += 1;
      totals.overdue.xp += amount;
    }
  }

  // 2. Missed habits.
  if (rules.habitMiss) {
    const habits = (await r.habits.list()).filter((habit) => habit.startDate <= date);
    const logsByHabit = await r.habits.logsByHabit(habits.map((habit) => habit.id));
    for (const habit of habits) {
      const logs = new Map<LogicalDate, LogCore>(logsByHabit.get(habit.id) ?? []);
      const missed = missedHabitOccurrences(
        habit,
        logs,
        date,
        settings['general.week_start'],
        settings['habits.partial_keeps_streak'],
      );
      const amount = capToBalance(
        habitMissPenalty(bases[habit.difficulty], rules.habitMiss.pct, missed),
        balance,
      );
      if (amount <= 0) continue;
      await r.xp.insert({
        amount: -amount,
        reason: 'penalty_habit_miss',
        sourceType: HABIT_PENALTY_SOURCE,
        sourceId: habitPenaltySourceId(habit.id, date),
        logicalDate: date,
        meta: { habitId: habit.id, missed, title: habit.title },
      });
      balance -= amount;
      totals.habits.habits += 1;
      totals.habits.xp += amount;
    }
  }

  // 3. Skill decay (a separate pool: the profile is not touched).
  if (rules.decay) {
    const curve = skillCurveFromSettings(settings);
    const skills = await r.skills.listSkills();
    const xp = await r.skills.xpTotals();
    const lastDates = await r.skills.lastXpDates();
    for (const skill of skills) {
      const info = skillLevelInfo(xp.get(skill.id) ?? 0, skill.maxLevel, curve);
      const amount = skillDecay({
        lastXpDate: lastDates.get(skill.id) ?? null,
        closedDate: date,
        xpIntoLevel: info.xpIntoLevel,
        mastered: info.mastered,
        rule: rules.decay,
      });
      if (amount <= 0) continue;
      await r.xp.insert({
        amount: -amount,
        reason: 'skill_decay',
        sourceType: SKILL_DECAY_SOURCE,
        sourceId: skill.id,
        skillId: skill.id,
        countsForProfile: false,
        logicalDate: date,
      });
      totals.decay.skills += 1;
      totals.decay.xp += amount;
    }
  }

  return totals;
}
