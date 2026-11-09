import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { plannedEndMs } from '@/domain/focus/rules';
import { bus } from '@/services/bus';
import { systemClock } from '@/services/clock';
import { toast } from '@/ui/toast/toastStore';
import { focusActions } from './actions';
import { useActiveFocus } from './hooks';

/** setTimeout cannot wait longer than this (~24.8 days); sessions are hours at most. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Keeps focus sessions honest while the dashboard is not on screen: finishes a session whose time
 * ran out while the app was closed, fires the end of the running one, and announces a finished
 * session with a toast. Renders nothing; mount once in the shell.
 */
export function FocusEffects(): null {
  const { t } = useTranslation('dashboard');
  const active = useActiveFocus();

  // A session left over from the last run, or one that is due right now.
  useEffect(() => {
    void focusActions.finishIfDue();
  }, []);

  // The timer: wake up at the planned end. After a sleep the timeout fires late, which is fine —
  // the minutes come from the timestamps, not from the wait.
  const startedAt = active?.startedAt;
  const planned = active?.plannedMinutes;
  useEffect(() => {
    if (startedAt === undefined || planned === undefined) return undefined;
    const wait = plannedEndMs(Date.parse(startedAt), planned) - systemClock.now().getTime();
    const timer = setTimeout(
      () => {
        void focusActions.finishIfDue();
      },
      Math.min(Math.max(wait, 0), MAX_TIMEOUT_MS),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [startedAt, planned]);

  useEffect(
    () =>
      bus.on('focus.session_ended', (event) => {
        if (event.minutes <= 0) return;
        toast.success(
          t(event.completed ? 'focus.done_title' : 'focus.stopped_title'),
          event.xp > 0
            ? t('focus.done_detail', { minutes: event.minutes, xp: event.xp })
            : t('focus.done_detail_no_xp', { minutes: event.minutes }),
        );
      }),
    [t],
  );

  return null;
}
