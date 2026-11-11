import { LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isIdleTooLong, PIN_MAX_LENGTH } from '@/domain/lock/pin';
import { useSetting } from '@/features/settings/hooks';
import { systemClock } from '@/services/clock';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Input';
import { hasPin, lockNow, unlock, useLockStore } from './service';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;
const IDLE_CHECK_MS = 20_000;
/** The start-up lock runs once per window load, not on every remount. */
let startupHandled = false;

/**
 * Locks the app at start and after `privacy.lock_after_minutes` without input, while
 * `privacy.app_lock` is on and a PIN is stored. Renders the lock screen while locked.
 */
export function AppLockGate(): ReactElement | null {
  const enabled = useSetting('privacy.app_lock');
  const afterMinutes = useSetting('privacy.lock_after_minutes');
  const locked = useLockStore((state) => state.locked);

  // At start (and when the lock is switched on elsewhere) lock only if a PIN really exists:
  // a restored database on another PC has the setting but not the credential.
  // Switching the lock on in Settings does not lock at once; only the start of the app does.
  useEffect(() => {
    if (startupHandled) return;
    startupHandled = true;
    if (!enabled) return;
    hasPin()
      .then((present) => {
        if (present) lockNow();
      })
      .catch((error: unknown) => {
        logger.error('checking the app-lock PIN failed', error);
      });
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    useLockStore.setState({ lastActivity: systemClock.now().getTime() });
    const onActivity = (): void => {
      useLockStore.setState({ lastActivity: systemClock.now().getTime() });
    };
    for (const name of ACTIVITY_EVENTS)
      window.addEventListener(name, onActivity, { passive: true });
    const timer = window.setInterval(() => {
      const state = useLockStore.getState();
      if (state.locked) return;
      if (
        isIdleTooLong({
          lastActivityMs: state.lastActivity,
          nowMs: systemClock.now().getTime(),
          afterMinutes,
        })
      ) {
        void hasPin().then((present) => {
          if (present) lockNow();
        });
      }
    }, IDLE_CHECK_MS);
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
      window.clearInterval(timer);
    };
  }, [enabled, afterMinutes]);

  return enabled && locked ? <LockScreen /> : null;
}

function LockScreen(): ReactElement {
  const { t } = useTranslation('settings');
  const [pin, setPinText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (busy || pin.length === 0) return;
    setBusy(true);
    void unlock(pin)
      .then((result) => {
        if (result.ok) return;
        setPinText('');
        setMessage(
          result.waitSeconds > 0
            ? t('privacy.lock_screen.wait', { count: result.waitSeconds })
            : t('privacy.lock_screen.wrong'),
        );
        input.current?.focus();
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-title"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-bg/95 backdrop-blur-xl"
    >
      <form onSubmit={submit} className="flex w-72 flex-col items-center gap-4 text-center">
        <span className="flex size-12 items-center justify-center rounded-full border border-border-strong text-text-muted">
          <LockKeyhole size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div>
          <h1 id="app-lock-title" className="text-[16px] text-text">
            {t('privacy.lock_screen.title')}
          </h1>
          <p className="mt-1 text-[13px] text-text-muted">{t('privacy.lock_screen.hint')}</p>
        </div>
        <TextInput
          ref={input}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={PIN_MAX_LENGTH}
          aria-label={t('privacy.lock_screen.pin')}
          aria-describedby={message ? 'app-lock-message' : undefined}
          value={pin}
          onChange={(event) => {
            setPinText(event.target.value.replace(/\D/g, ''));
            setMessage(null);
          }}
          className="tabular w-full text-center text-[18px] tracking-[0.4em]"
        />
        <p id="app-lock-message" role="alert" className="min-h-5 text-[13px] text-danger">
          {message}
        </p>
        <Button type="submit" variant="primary" disabled={busy || pin.length === 0}>
          {t('privacy.lock_screen.unlock')}
        </Button>
      </form>
    </div>
  );
}
