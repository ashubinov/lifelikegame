/**
 * Focus sessions (docs/features/reviews-journal-focus.md "Focus mode"). M7 ships the engine the
 * dashboard's timer widget needs: start, stop, finish at the planned end, restore after a restart,
 * and the XP of docs/04-gamification.md §1.5. M9 adds "strict" (an early stop is abandoned and
 * earns nothing) and the linked task's skill shares; breaks, the overlay, ambient sounds and the
 * tray timer live in the UI layer (`FocusEffects`, `breaks.ts`).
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
import { earlyStopOutcome } from '@/domain/focus/cycle';
import { announceAward, awardProfileXp } from '../gamification/award';
import {
  NO_SKILL_AWARD,
  announceSkillAward,
  awardSkillShares,
  type SkillAwardResult,
} from '../gamification/skillAward';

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
  /** Stopped early with `focus.strict` on: recorded as abandoned, no XP. */
  abandoned: boolean;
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
      const early = completed ? null : earlyStopOutcome(settings['focus.strict']);
      await r.focus.finish(active.id, {
        endedAt: new Date(Math.min(endMs, nowMs)),
        actualMinutes: minutes,
        completed,
        reason: early?.reason ?? null,
      });
      await r.focus.closeStale(null, clock.now());
      const logicalDate = getLogicalDate(
        new Date(Math.min(endMs, nowMs)),
        settings['general.day_start_hour'],
        timeZone,
      );
      const amount =
        early && !early.paysXp ? 0 : focusXp(minutes, completed, settings['xp.focus_per_5min']);
      const award = await awardProfileXp(r, settings, {
        amount,
        reason: 'focus',
        sourceType: 'focus_session',
        sourceId: active.id,
        logicalDate,
      });
      // Focus XP also goes to the linked task's skills (gamification §1.5); a subtask without
      // links of its own uses its parent's.
      let skillAward: SkillAwardResult = NO_SKILL_AWARD;
      if (award.amount > 0 && active.taskId !== null) {
        const task = await r.tasks.get(active.taskId);
        const ids = [active.taskId, ...(task?.parentTaskId ? [task.parentTaskId] : [])];
        const links = await r.skills.taskSkills(ids);
        const own = links.get(active.taskId) ?? [];
        skillAward = await awardSkillShares(r, settings, {
          amount: award.amount,
          reason: 'focus',
          sourceType: 'focus_session',
          sourceId: active.id,
          logicalDate,
          links:
            own.length > 0 ? own : task?.parentTaskId ? (links.get(task.parentTaskId) ?? []) : [],
        });
      }
      return {
        active,
        minutes,
        completed,
        award,
        skillAward,
        logicalDate,
        abandoned: early?.reason === 'abandoned',
      };
    });
    if (!outcome) return undefined;
    const { active, minutes, completed, award, skillAward, logicalDate, abandoned } = outcome;
    announceAward(bus, award, { reason: 'focus', sourceId: active.id, logicalDate });
    announceSkillAward(bus, skillAward, { reason: 'focus', sourceId: active.id });
    bus.emit({
      type: 'focus.session_ended',
      sessionId: active.id,
      taskId: active.taskId,
      minutes,
      completed,
      abandoned,
      xp: award.amount,
      logicalDate,
    });
    return { sessionId: active.id, minutes, completed, abandoned, xp: award.amount };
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
