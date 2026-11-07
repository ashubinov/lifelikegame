import type { Clock } from '@/domain/time';

/** A controllable clock for tests (docs/testing.md "Test utilities"). */
export class FakeClock implements Clock {
  private current: Date;

  constructor(start: Date | string = '2026-01-01T12:00:00.000Z') {
    this.current = new Date(start);
  }

  now(): Date {
    return new Date(this.current);
  }

  /** Jump to an absolute instant. */
  setTime(value: Date | string): this {
    this.current = new Date(value);
    return this;
  }

  advanceMs(ms: number): this {
    this.current = new Date(this.current.getTime() + ms);
    return this;
  }

  advanceMinutes(minutes: number): this {
    return this.advanceMs(minutes * 60_000);
  }

  advanceHours(hours: number): this {
    return this.advanceMs(hours * 3_600_000);
  }

  /** Moves forward by exact 24h multiples (DST-agnostic on purpose). */
  advanceDays(days: number): this {
    return this.advanceMs(days * 86_400_000);
  }
}
