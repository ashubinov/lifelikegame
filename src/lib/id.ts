import { v7 as uuidv7 } from 'uuid';

/**
 * A new UUID v7 (time-ordered) for primary keys.
 * Pass `now` from a `Clock` in tests to get deterministic ordering.
 */
export function newId(now?: Date): string {
  return uuidv7(now ? { msecs: now.getTime() } : undefined);
}
