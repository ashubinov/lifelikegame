/**
 * DayRollover (docs/01-architecture.md §6): when the logical date changes, close the days that
 * have ended. Closing a day carries unfinished tasks forward (per `tasks.rollover`) and writes a
 * `day_closures` row with a summary. The routine is idempotent — each day is closed once, in its
 * own transaction — so after the app was off for several days it simply catches up.
 *
 * Closing a day also finalises the streaks (a habit or the global streak that would break spends a
 * freeze token, tokens are earned — features/habits/dayClose.ts), and a new day tops up the
 * lazily materialised instances of recurring series. In hard / custom mode the penalties of
 * docs/04-gamification.md §5 are applied (features/gamification/penalties.ts).
 */
import type { Repositories } from '@/db/instance';
import type { DaySummary } from '@/domain/gamification/events';
import type { Settings } from '@/domain/settings/schema';
import { isOpenGoal } from '@/domain/goals/types';
import { closableDates, planRollover } from '@/domain/tasks/rollover';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import { loadGoalsSnapshot } from '@/features/goals/load';
import { hasAnyPenalty, penaltyRules } from '@/domain/gamification/penalties';
import { applyDayPenalties } from '@/features/gamification/penalties';
import { closeHabitsForDay } from '@/features/habits/dayClose';
import { materializeAll } from '@/features/tasks/recurrenceOps';
import type { DomainEventMap, EventBus } from './bus';
import { logger } from './logger';

export interface DayRolloverDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
}

export interface RolloverReport {
  /** Days closed by this run, oldest first. */
  closed: LogicalDate[];
  /** Tasks carried to a later day across all closed days. */
  movedTasks: number;
}

/** How often the app re-checks the date while it is running. */
export const ROLLOVER_CHECK_INTERVAL_MS = 60_000;

export function createDayRollover(deps: DayRolloverDeps) {
  const { repos, clock, getSettings, timeZone, bus } = deps;
  let inFlight: Promise<RolloverReport> | null = null;
  /** The day for which recurring series were last topped up. */
  let materializedFor: LogicalDate | null = null;

  async function closeDay(date: LogicalDate): Promise<{ summary: DaySummary } | null> {
    const settings = getSettings();
    const outcome = await repos.inTx(async (r) => {
      if (await r.closures.isClosed(date)) return null;

      const rollable = await r.tasks.listRollable(date);
      const moves = planRollover(rollable, date, settings['tasks.rollover']);
      await r.tasks.applyRollover(moves);

      const habitClose = await closeHabitsForDay(r, date, settings);
      const xpEarned = await r.xp.profileXpOn(date);
      // After the freezes: an occurrence a token protected is never a miss.
      const penalties = await applyDayPenalties(r, date, settings);
      const penaltyXp = penalties.overdue.xp + penalties.habits.xp;

      const summary: DaySummary = {
        tasksDone: await r.tasks.countDoneOn(date),
        xpEarned,
        rolledOver: moves.length,
        penaltyXp,
        // Soft mode (the default) keeps the summary as it always was.
        ...(hasAnyPenalty(penaltyRules(settings))
          ? {
              penalties: {
                overdueTasks: penalties.overdue.tasks,
                overdueXp: penalties.overdue.xp,
                missedHabits: penalties.habits.habits,
                habitXp: penalties.habits.xp,
                decayedSkills: penalties.decay.skills,
                decayXp: penalties.decay.xp,
              },
            }
          : {}),
        habitsDone: habitClose.habitsDone,
        habitsFrozen: habitClose.habitsFrozen,
        streakFrozen: habitClose.streakFrozen,
        freezesEarned: habitClose.freezesEarned,
      };
      await r.closures.insert(date, summary);
      return { summary };
    });
    if (outcome) bus.emit({ type: 'day.closed', date, summary: outcome.summary });
    return outcome;
  }

  /**
   * One `goal.progress_snapshot` per closed day (docs/features/stats-and-dashboard.md, chart 9):
   * the progress of every open goal, so the Stats page can draw it over time. After a long
   * absence only the newest closed day gets one — the past progress cannot be reconstructed, and
   * several identical snapshots would draw a flat line that never happened. Failing to write it
   * never undoes the closing.
   */
  async function snapshotGoals(date: LogicalDate, today: LogicalDate): Promise<void> {
    try {
      const snapshot = await loadGoalsSnapshot(repos, { settings: getSettings(), today, timeZone });
      const goals: Record<string, number> = {};
      for (const goal of snapshot.goals) {
        const view = snapshot.views.get(goal.id);
        if (view && isOpenGoal(goal)) goals[goal.id] = Math.round(view.progress * 1000) / 1000;
      }
      if (Object.keys(goals).length > 0) {
        await repos.activity.append('goal.progress_snapshot', { goals }, date);
      }
    } catch (error) {
      logger.warn('could not write the goal progress snapshot', error);
    }
  }

  async function run(): Promise<RolloverReport> {
    const settings = getSettings();
    const dayStart = settings['general.day_start_hour'];
    const today = getLogicalDate(clock.now(), dayStart, timeZone);
    const profile = await repos.profile.get();
    const dates = closableDates({
      lastClosed: await repos.closures.lastClosedDate(),
      firstDay: getLogicalDate(new Date(profile.createdAt), dayStart, timeZone),
      today,
    });

    const report: RolloverReport = { closed: [], movedTasks: 0 };
    for (const date of dates) {
      const result = await closeDay(date);
      if (!result) continue;
      report.closed.push(date);
      report.movedTasks += result.summary.rolledOver;
    }

    const newest = report.closed.at(-1);
    if (newest !== undefined) await snapshotGoals(newest, today);

    if (materializedFor !== today) {
      // Look before opening a write transaction: most installations have no recurring series, and
      // a needless `BEGIN IMMEDIATE` on every start would only add a chance to collide.
      const hasSeries = (await repos.tasks.listTemplates()).length > 0;
      const created = hasSeries
        ? await repos.inTx((r) => materializeAll(r, today, settings['general.week_start']))
        : 0;
      materializedFor = today;
      if (created > 0) bus.emit({ type: 'recurrence.materialized', created });
    }
    return report;
  }

  /** Closes every finished-but-unclosed day. Concurrent calls share one run. */
  function check(): Promise<RolloverReport> {
    inFlight ??= run().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    check,

    /**
     * Checks now, then every minute and whenever the window regains focus. Returns a stop
     * function. `onError` receives failures (the loop keeps running).
     */
    start(onError: (error: unknown) => void, target: Window = window): () => void {
      const tick = (): void => {
        check().catch(onError);
      };
      tick();
      const timer = setInterval(tick, ROLLOVER_CHECK_INTERVAL_MS);
      const onVisible = (): void => {
        if (target.document.visibilityState === 'visible') tick();
      };
      target.addEventListener('focus', tick);
      target.document.addEventListener('visibilitychange', onVisible);
      return () => {
        clearInterval(timer);
        target.removeEventListener('focus', tick);
        target.document.removeEventListener('visibilitychange', onVisible);
      };
    },
  };
}

export type DayRollover = ReturnType<typeof createDayRollover>;
