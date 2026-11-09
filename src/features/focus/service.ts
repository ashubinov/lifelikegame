/**
 * Focus sessions (docs/features/reviews-journal-focus.md "Focus mode"). M7 ships the engine the
 * dashboard's timer widget needs: start, stop, finish at the planned end, restore after a restart,
 * and the XP of docs/04-gamification.md §1.5. The full-screen focus mode with breaks, ambient
 * sounds and the tray timer arrives in M9 on top of this.
 *
 * The timer is a pair of timestamps in `focus_sessions`, so a restart, a sleeping computer or a
 * hidden window cannot make it drift.
 */
import type { Repositories } from '@/db/instance';
import type { FocusSession } from '@/db/repositories/focusRepo';
import {
  clampPlannedMinutes,
  elapsedMinutes,
  focusXp,
  isDue,
  plannedEndMs,
} from '@/domain/focus/rules';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { announceAward, awardProfileXp } from '../gamification/award';

export type FocusErrorCode = 'already_running' | 'not_running' | 'task_not_found';

export class FocusError extends Error {
  constructor(readonly code: FocusErrorCode) {
    super(code);
    this.name = 'FocusError';
  }
}

export interface FocusServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
}

export interface FocusResult {
  sessionId: string;
  minutes: number;
  completed: boolean;
  xp: number;
}

export function createFocusService(deps: FocusServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus } = deps;

  async function current(): Promise<FocusSession | undefined> {
    return repos.focus.findActive();
  }

  /** Starts a session, optionally on an open task. Only one can run at a time. */
  async function start(input: { taskId?: string | null; minutes?: number }): Promise<FocusSession> {
    const planned = clampPlannedMinutes(input.minutes ?? getSettings()['focus.length_minutes']);
    const session = await repos.inTx(async (r) => {
      if (await r.focus.findActive()) throw new FocusError('already_running');
      const taskId = input.taskId ?? null;
      if (taskId !== null) {
        const task = await r.tasks.get(taskId);
        if (task?.deletedAt !== null) throw new FocusError('task_not_found');
      }
      return r.focus.insert({ taskId, plannedMinutes: planned });
    });
    bus.emit({
      type: 'focus.session_started',
      sessionId: session.id,
      taskId: session.taskId,
      plannedMinutes: session.plannedMinutes,
    });
    return session;
  }

  /**
   * Ends the running session. `timer` is the planned end (also used when the app finds an overdue
   * session after a restart): the full planned time counts and the completion bonus is paid.
   * `stop` is the user pressing stop: the whole minutes so far count, and the bonus only if the
   * time was in fact up.
   */
  async function finish(kind: 'timer' | 'stop'): Promise<FocusResult | undefined> {
    const settings = getSettings();
    const outcome = await repos.inTx(async (r) => {
      const active = await r.focus.findActive();
      if (!active) return undefined;
      const startedMs = Date.parse(active.startedAt);
      const nowMs = clock.now().getTime();
      const completed = kind === 'timer' || isDue(startedMs, active.plannedMinutes, nowMs);
      const endMs = completed ? plannedEndMs(startedMs, active.plannedMinutes) : nowMs;
      const minutes = completed
        ? active.plannedMinutes
        : elapsedMinutes(startedMs, nowMs, active.plannedMinutes);
      await r.focus.finish(active.id, {
        endedAt: new Date(Math.min(endMs, nowMs)),
        actualMinutes: minutes,
        completed,
        reason: completed ? null : 'stopped',
      });
      await r.focus.closeStale(null, clock.now());
      const logicalDate = getLogicalDate(
        new Date(Math.min(endMs, nowMs)),
        settings['general.day_start_hour'],
        timeZone,
      );
      const award = await awardProfileXp(r, settings, {
        amount: focusXp(minutes, completed, settings['xp.focus_per_5min']),
        reason: 'focus',
        sourceType: 'focus_session',
        sourceId: active.id,
        logicalDate,
      });
      return { active, minutes, completed, award, logicalDate };
    });
    if (!outcome) return undefined;
    const { active, minutes, completed, award, logicalDate } = outcome;
    announceAward(bus, award, { reason: 'focus', sourceId: active.id, logicalDate });
    bus.emit({
      type: 'focus.session_ended',
      sessionId: active.id,
      taskId: active.taskId,
      minutes,
      completed,
      xp: award.amount,
      logicalDate,
    });
    return { sessionId: active.id, minutes, completed, xp: award.amount };
  }

  /**
   * Called at start-up and whenever a timer should have fired: a session whose time ran out while
   * the app was closed is finished as completed (never more than the planned minutes).
   */
  async function finishIfDue(): Promise<FocusResult | undefined> {
    const active = await repos.focus.findActive();
    if (!active) return undefined;
    if (!isDue(Date.parse(active.startedAt), active.plannedMinutes, clock.now().getTime())) {
      return undefined;
    }
    return finish('timer');
  }

  return { current, start, finish, finishIfDue };
}

export type FocusService = ReturnType<typeof createFocusService>;
