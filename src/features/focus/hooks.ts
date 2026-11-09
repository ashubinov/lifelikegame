import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getRepos } from '@/db/instance';
import type { FocusSession } from '@/db/repositories/focusRepo';
import { systemClock } from '@/services/clock';
import { PROGRESS_ROOT } from '@/services/queryInvalidation';

export const activeFocusKey = [PROGRESS_ROOT, 'focus', 'active'] as const;

/** The session that is running now, or `null`. `undefined` until the first read finishes. */
export function useActiveFocus(): FocusSession | null | undefined {
  return useQuery({
    queryKey: activeFocusKey,
    queryFn: async () => (await getRepos().focus.findActive()) ?? null,
  }).data;
}

/** The current time in ms, refreshed every second while `active` (a countdown re-renders; idle does not). */
export function useNowMs(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => systemClock.now().getTime());
  useEffect(() => {
    if (!active) return undefined;
    const tick = (): void => {
      setNow(systemClock.now().getTime());
    };
    tick();
    const timer = setInterval(tick, intervalMs);
    // A hidden window throttles timers; the timestamps stay right, so refresh on return.
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [active, intervalMs]);
  return now;
}
