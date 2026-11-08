/**
 * Keeps TanStack Query caches fresh: domain events on the bus map to query-key roots that are
 * invalidated (docs/01-architecture.md §2, step 5). Actions never touch the query client.
 *
 * Roots: `['tasks', …]` for task lists/details, `['goals', …]` for goals, milestones and areas,
 * `['progress', …]` for XP, level and streak. A goal's progress is derived from its tasks, so
 * every task event makes the goal queries stale too.
 */
import type { QueryClient } from '@tanstack/react-query';
import type { DomainEvent, DomainEventMap, EventBus } from './bus';

export const TASKS_ROOT = 'tasks';
export const GOALS_ROOT = 'goals';
export const PROGRESS_ROOT = 'progress';

/** Which query roots an event makes stale. */
export function rootsFor(type: DomainEvent['type']): readonly string[] {
  switch (type) {
    case 'task.created':
    case 'task.updated':
    case 'task.deleted':
    case 'task.restored':
    case 'tasks.reordered':
      return [TASKS_ROOT, GOALS_ROOT];
    case 'task.completed':
    case 'task.uncompleted':
      return [TASKS_ROOT, GOALS_ROOT, PROGRESS_ROOT];
    case 'day.closed':
      return [TASKS_ROOT, PROGRESS_ROOT];
    case 'goal.created':
    case 'goal.updated':
    case 'goals.reordered':
    case 'goal.metric_logged':
    case 'milestone.created':
    case 'milestone.updated':
    case 'milestones.reordered':
    case 'areas.changed':
      return [GOALS_ROOT];
    case 'goal.deleted':
    case 'goal.restored':
    case 'milestone.deleted':
    case 'milestone.restored':
      // Deleting or restoring unlinks / re-links tasks.
      return [GOALS_ROOT, TASKS_ROOT];
    case 'goal.completed':
    case 'goal.reopened':
    case 'milestone.completed':
    case 'milestone.reopened':
      return [GOALS_ROOT, PROGRESS_ROOT];
    case 'xp.gained':
    case 'xp.reverted':
    case 'level.up':
      return [PROGRESS_ROOT];
    default:
      return [];
  }
}

/**
 * Subscribes to the bus. Several events from one action (completed + xp.gained + level.up) are
 * coalesced into a single invalidation per root. Returns the unsubscribe function.
 */
export function installQueryInvalidation(
  client: Pick<QueryClient, 'invalidateQueries'>,
  bus: EventBus<DomainEventMap>,
): () => void {
  const pending = new Set<string>();
  let scheduled = false;

  const flush = (): void => {
    scheduled = false;
    const roots = [...pending];
    pending.clear();
    for (const root of roots) {
      void client.invalidateQueries({ queryKey: [root] });
    }
  };

  return bus.onAny((event) => {
    const roots = rootsFor(event.type);
    if (roots.length === 0) return;
    for (const root of roots) pending.add(root);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(flush);
    }
  });
}
