/**
 * Typed domain event bus (docs/01-architecture.md §3).
 *
 * Actions emit events *after* their transaction commits. UI effects (toasts,
 * overlays, sounds) and services (achievements, vault mirror) subscribe here
 * instead of being called from inside actions.
 *
 * Later milestones extend `DomainEventMap` (task.completed, xp.gained, level.up, …).
 */

/** Event name → payload. Add new events here; the union below is derived from it. */
export interface DomainEventMap {
  'settings.changed': { key: string };
  'theme.changed': { themeId: string };
}

/** Any object type whose keys are event names and values are payload objects. */
type EventMap = object;

/** `{ type: 'settings.changed', key }` — a discriminated union over the event map. */
export type BusEvent<M extends EventMap> = {
  [K in keyof M & string]: { type: K } & M[K];
}[keyof M & string];

export type DomainEvent = BusEvent<DomainEventMap>;

export interface EventBus<M extends EventMap> {
  /** Subscribe to one event type. Returns an unsubscribe function. */
  on<K extends keyof M & string>(
    type: K,
    handler: (event: Extract<BusEvent<M>, { type: K }>) => void,
  ): () => void;
  /** Subscribe to every event (used by the activity log). */
  onAny(handler: (event: BusEvent<M>) => void): () => void;
  /** Deliver an event synchronously to all current subscribers, in subscription order. */
  emit(event: BusEvent<M>): void;
  /** Remove every subscriber (tests, hot reload). */
  clear(): void;
}

export interface EventBusOptions {
  /** Called when a subscriber throws. A failing subscriber never breaks the others. */
  onError?: (error: unknown, event: { type: string }) => void;
}

type AnyHandler = (event: never) => void;

export function createEventBus<M extends EventMap>(options: EventBusOptions = {}): EventBus<M> {
  const byType = new Map<string, Set<AnyHandler>>();
  const any = new Set<(event: BusEvent<M>) => void>();
  const onError =
    options.onError ??
    ((error: unknown, event: { type: string }) => {
      console.error(`[bus] subscriber for "${event.type}" failed`, error);
    });

  function safeCall(fn: () => void, event: { type: string }): void {
    try {
      fn();
    } catch (error) {
      onError(error, event);
    }
  }

  return {
    on(type, handler) {
      let set = byType.get(type);
      if (!set) {
        set = new Set();
        byType.set(type, set);
      }
      const stored = handler as AnyHandler;
      set.add(stored);
      return () => {
        byType.get(type)?.delete(stored);
      };
    },

    onAny(handler) {
      any.add(handler);
      return () => {
        any.delete(handler);
      };
    },

    emit(event) {
      // Copy so handlers may (un)subscribe while we iterate.
      const typed = [...(byType.get(event.type) ?? [])];
      for (const handler of typed) {
        safeCall(() => {
          (handler as (e: BusEvent<M>) => void)(event);
        }, event);
      }
      for (const handler of [...any]) {
        safeCall(() => {
          handler(event);
        }, event);
      }
    },

    clear() {
      byType.clear();
      any.clear();
    },
  };
}

/** The app-wide bus. */
export const bus: EventBus<DomainEventMap> = createEventBus<DomainEventMap>();
