import { v7 as uuidv7 } from 'uuid';

let lastMsecs = -1;
let lastSeq = 0;

/**
 * A new UUID v7 (time-ordered) for primary keys.
 *
 * Pass `now` from a `Clock` in tests to get deterministic ordering. Ids made within the same
 * millisecond (one action often writes several rows) still sort in creation order: the library
 * only guarantees that when it reads the clock itself, so a per-millisecond counter is fed in.
 */
export function newId(now?: Date): string {
  if (!now) return uuidv7();
  const msecs = now.getTime();
  if (msecs === lastMsecs) {
    lastSeq += 1;
  } else {
    lastMsecs = msecs;
    lastSeq = 0;
  }
  return uuidv7({ msecs, seq: lastSeq });
}
