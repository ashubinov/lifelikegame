/**
 * DayRollover (docs/01-architecture.md §6): when the logical date changes, close the days that
 * have ended. Closing a day carries unfinished tasks forward (per `tasks.rollover`) and writes a
 * `day_closures` row with a summary. The routine is idempotent — each day is closed once, in its
 * own transaction — so after the app was off for several days it simply catches up.
 *
 * Penalties (hard mode) and habit/streak finalisation join this routine in M3 and M9.
 */
import type { Repositories } from '@/db/instance';
import type { DaySummary } from '@/domain/gamification/events';
import type { Settings } from '@/domain/settings/schema';
import { closableDates, planRollover } from '@/domain/tasks/rollover';
import { getLogicalDate, type Clock, type LogicalDate } from '@/domain/time';
import type { DomainEventMap, EventBus } from './bus';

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

  async function closeDay(date: LogicalDate): Promise<{ summary: DaySummary } | null> {
    const settings = getSettings();
    const outcome = await repos.inTx(async (r) => {
      if (await r.closures.isClosed(date)) return null;

      const rollable = await r.tasks.listRollable(date);
      const moves = planRollover(rollable, date, settings['tasks.rollover']);
      await r.tasks.applyRollover(moves);

      const summary: DaySummary = {
        tasksDone: await r.tasks.countDoneOn(date),
        xpEarned: await r.xp.profileXpOn(date),
        rolledOver: moves.length,
        penaltyXp: 0,
      };
      await r.closures.insert(date, summary);
      return { summary };
    });
    if (outcome) bus.emit({ type: 'day.closed', date, summary: outcome.summary });
    return outcome;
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
