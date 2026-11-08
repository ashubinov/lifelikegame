import { useEffect, useState } from 'react';
import { getLogicalDate, type LogicalDate } from '@/domain/time';
import { systemClock, systemTimeZone } from '@/services/clock';
import { useSetting } from '../settings/hooks';

/** How often the displayed "today" re-checks the clock while the window is open. */
const REFRESH_MS = 30_000;

/**
 * The current logical date, kept fresh: it rolls over at `general.day_start_hour` without a
 * reload, and is re-read when the window regains focus (e.g. after the computer slept).
 */
export function useToday(): LogicalDate {
  const dayStart = useSetting('general.day_start_hour');
  const [now, setNow] = useState(() => systemClock.now());

  useEffect(() => {
    const refresh = (): void => {
      setNow(systemClock.now());
    };
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return getLogicalDate(now, dayStart, systemTimeZone());
}
