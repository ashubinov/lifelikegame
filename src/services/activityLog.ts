/**
 * Appends domain events to the `activity_log` table (docs/01-architecture.md §3). The table
 * feeds the Stats screen and the achievement engine, so only events that describe what the
 * user *did* are kept; settings and undo bookkeeping are noise.
 */
import type { Repositories } from '@/db/instance';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock } from '@/domain/time';
import type { DomainEvent, DomainEventMap, EventBus } from './bus';

const LOGGED: ReadonlySet<DomainEvent['type']> = new Set([
  'task.created',
  'task.completed',
  'task.uncompleted',
  'task.deleted',
  'goal.created',
  'goal.completed',
  'goal.reopened',
  'goal.deleted',
  'milestone.completed',
  'milestone.reopened',
  'habit.created',
  'habit.logged',
  'habit.log_cleared',
  'xp.gained',
  'xp.reverted',
  'level.up',
  'day.closed',
  'focus.session_ended',
]);

export interface ActivityLogDeps {
  repos: Pick<Repositories, 'activity'>;
  bus: EventBus<DomainEventMap>;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  onError: (error: unknown) => void;
}

/** Subscribes to the bus. Returns the unsubscribe function. */
export function installActivityLog(deps: ActivityLogDeps): () => void {
  const { repos, bus, clock, getSettings, timeZone, onError } = deps;
  // Writes are chained so entries keep the order in which events were emitted.
  let chain: Promise<unknown> = Promise.resolve();

  return bus.onAny((event) => {
    if (!LOGGED.has(event.type)) return;
    const { type, ...payload } = event;
    const logicalDate = getLogicalDate(
      clock.now(),
      getSettings()['general.day_start_hour'],
      timeZone,
    );
    chain = chain.then(() => repos.activity.append(type, payload, logicalDate)).catch(onError);
  });
}
