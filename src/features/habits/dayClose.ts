/**
 * Habit and streak work that belongs to closing a logical day (docs/04-gamification.md §4.3),
 * run by `DayRollover` inside the day's transaction:
 *
 *  1. a habit whose streak would break gets a `frozen` log and spends one of its tokens
 *     (`streak.auto_freeze`); otherwise the streak simply resets;
 *  2. the same for the global streak, with the profile's tokens (the day is recorded as frozen in
 *     the closure summary and counts as active);
 *  3. tokens are earned: one per 14 counted occurrences of a habit (max 2 held), one per 7 active
 *     days (max 3 held).
 *
 * Everything keys on the day being closed, so closing it again (impossible: `day_closures` is
 * unique) or catching up several days in order is deterministic.
 */
import type { TxRepositories } from '@/db/instance';
import {
  GLOBAL_FREEZE_EVERY,
  GLOBAL_FREEZE_MAX,
  HABIT_FREEZE_EVERY,
  HABIT_FREEZE_MAX,
  earnsFreeze,
} from '@/domain/gamification/habits';
import { runEndingAt, wouldBreak } from '@/domain/gamification/streak';
import { computeHabitStreak, breaksOnClose } from '@/domain/habits/streak';
import { countsAsDone } from '@/domain/habits/logs';
import { isScheduledOn } from '@/domain/habits/schedule';
import type { LogCore } from '@/domain/habits/types';
import type { Settings } from '@/domain/settings/schema';
import { endOfWeek, startOfWeek, type LogicalDate } from '@/domain/time';
import { loadActiveDays } from '../gamification/streakData';

export interface HabitDayClose {
  habitsDone: number;
  habitsFrozen: number;
  streakFrozen: boolean;
  freezesEarned: number;
}

type CloseRepos = Pick<TxRepositories, 'habits' | 'tasks' | 'closures' | 'profile'>;

export async function closeHabitsForDay(
  r: CloseRepos,
  date: LogicalDate,
  settings: Settings,
): Promise<HabitDayClose> {
  const weekStart = settings['general.week_start'];
  const partialKeepsStreak = settings['habits.partial_keeps_streak'];
  const autoFreeze = settings['streak.auto_freeze'];
  const opts = { weekStart, partialKeepsStreak };

  let habitsFrozen = 0;
  let freezesEarned = 0;

  const habits = (await r.habits.list()).filter((habit) => habit.startDate <= date);
  const logsByHabit = await r.habits.logsByHabit(habits.map((habit) => habit.id));

  for (const habit of habits) {
    const logs = new Map<LogicalDate, LogCore>(logsByHabit.get(habit.id) ?? []);
    let tokens = habit.freezeTokens;
    let frozeToday = false;

    if (autoFreeze && tokens > 0 && breaksOnClose(habit, logs, date, opts)) {
      await r.habits.insertLog({ habitId: habit.id, date, value: 0, status: 'frozen' });
      logs.set(date, { status: 'frozen', value: 0 });
      tokens -= 1;
      habitsFrozen += 1;
      frozeToday = true;
    }

    // Earn a token when this very day pushed the streak onto a multiple of 14.
    if (!frozeToday && tokens < HABIT_FREEZE_MAX) {
      const streak = computeHabitStreak(habit, logs, {
        ...opts,
        today: date,
        pendingToday: false,
      });
      const weekly = habit.schedule.type === 'times_per_week';
      const reachedToday = weekly
        ? date === endOfWeek(date, weekStart) && streak.lastCounted === startOfWeek(date, weekStart)
        : isScheduledOn(habit, date) &&
          streak.lastCounted === date &&
          logs.get(date)?.status !== 'frozen' &&
          countsAsDone(
            logs.get(date) ?? { status: 'skipped', value: 0 },
            habit.targetValue,
            partialKeepsStreak,
          );
      if (
        reachedToday &&
        earnsFreeze(streak.current, HABIT_FREEZE_EVERY, tokens, HABIT_FREEZE_MAX)
      ) {
        tokens += 1;
        freezesEarned += 1;
      }
    }

    if (tokens !== habit.freezeTokens) await r.habits.update(habit.id, { freezeTokens: tokens });
  }

  // ---- The global active-day streak ----
  const days = await loadActiveDays(r, settings);
  const profile = await r.profile.get();
  let globalTokens = profile.freezeTokens;
  let streakFrozen = false;

  if (autoFreeze && globalTokens > 0 && wouldBreak(days.active, date)) {
    streakFrozen = true;
    globalTokens -= 1;
    days.active.add(date);
  } else if (days.active.has(date)) {
    const run = runEndingAt(days.active, date);
    if (earnsFreeze(run, GLOBAL_FREEZE_EVERY, globalTokens, GLOBAL_FREEZE_MAX)) {
      globalTokens += 1;
      freezesEarned += 1;
    }
  }
  if (globalTokens !== profile.freezeTokens) await r.profile.update({ freezeTokens: globalTokens });

  return {
    habitsDone: await r.habits.countDoneOn(date),
    habitsFrozen,
    streakFrozen,
    freezesEarned,
  };
}
