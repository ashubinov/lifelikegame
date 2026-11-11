/**
 * App lock (docs/features/settings.md "Privacy & security"): `privacy.app_lock` + a PIN whose hash
 * lives in the credential manager. The app locks at start and after `privacy.lock_after_minutes`
 * without input; the lock screen covers everything until the PIN is entered.
 */
import { create } from 'zustand';
import { hashPin, isValidPin, lockoutSeconds, verifyPin } from '@/domain/lock/pin';
import { setSetting } from '@/features/settings/actions';
import { secrets } from '@/services/ai/secrets';
import { systemClock } from '@/services/clock';
import { setHotkeyGate } from '@/services/hotkeys';
import { logger } from '@/services/logger';

/** Credential-manager account of the PIN hash. */
export const PIN_ACCOUNT = 'app-lock-pin';

interface LockState {
  locked: boolean;
  failedAttempts: number;
  /** Epoch ms until which input is refused after too many wrong PINs. */
  blockedUntil: number;
  lastActivity: number;
}

export const useLockStore = create<LockState>()(() => ({
  locked: false,
  failedAttempts: 0,
  blockedUntil: 0,
  lastActivity: Date.now(),
}));

// No shortcut may reach the app behind the lock screen.
setHotkeyGate(() => useLockStore.getState().locked);

export function hasPin(): Promise<boolean> {
  return secrets.has(PIN_ACCOUNT);
}

function randomSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

/** Stores a new PIN and turns the lock on. */
export async function setPin(pin: string): Promise<void> {
  if (!isValidPin(pin)) throw new RangeError('invalid PIN');
  await secrets.set(PIN_ACCOUNT, await hashPin(pin, randomSalt()));
  await setSetting('privacy.app_lock', true);
}

/** Turns the lock off and forgets the PIN (after checking it). */
export async function disableLock(pin: string): Promise<boolean> {
  const stored = await secrets.get(PIN_ACCOUNT);
  if (stored !== null && !(await verifyPin(pin, stored))) return false;
  await secrets.delete(PIN_ACCOUNT);
  await setSetting('privacy.app_lock', false);
  return true;
}

export async function checkPin(pin: string): Promise<boolean> {
  const stored = await secrets.get(PIN_ACCOUNT);
  return stored !== null && verifyPin(pin, stored);
}

export function lockNow(): void {
  useLockStore.setState({ locked: true });
}

export type UnlockResult = { ok: true } | { ok: false; waitSeconds: number };

export async function unlock(pin: string): Promise<UnlockResult> {
  const now = systemClock.now().getTime();
  const state = useLockStore.getState();
  if (state.blockedUntil > now) {
    return { ok: false, waitSeconds: Math.ceil((state.blockedUntil - now) / 1000) };
  }
  let ok = false;
  try {
    ok = await checkPin(pin);
  } catch (error) {
    logger.error('reading the app-lock PIN failed', error);
  }
  if (ok) {
    useLockStore.setState({
      locked: false,
      failedAttempts: 0,
      blockedUntil: 0,
      lastActivity: now,
    });
    return { ok: true };
  }
  const failedAttempts = state.failedAttempts + 1;
  const wait = lockoutSeconds(failedAttempts);
  useLockStore.setState({ failedAttempts, blockedUntil: wait > 0 ? now + wait * 1000 : 0 });
  return { ok: false, waitSeconds: wait };
}
