import type { Clock } from '@/domain/time';

/** The real wall clock. Only services/UI may use it; domain code receives a `Clock`. */
export const systemClock: Clock = {
  now: () => new Date(),
};

/** The user's IANA time zone, e.g. `Europe/Moscow`. */
export function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
