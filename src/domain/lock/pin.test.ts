import { describe, expect, it } from 'vitest';
import { hashPin, isIdleTooLong, isValidPin, lockoutSeconds, verifyPin } from './pin';

const salt = new Uint8Array(16).fill(7);

describe('PIN', () => {
  it('accepts 4–8 digits only', () => {
    expect(isValidPin('1234')).toBe(true);
    expect(isValidPin('12345678')).toBe(true);
    for (const bad of ['', '123', '123456789', '12a4', '١٢٣٤', ' 1234']) {
      expect(isValidPin(bad), bad).toBe(false);
    }
  });

  it('hashes with a salt and verifies only the same PIN', async () => {
    const stored = await hashPin('2468', salt, 1000);
    expect(stored).toMatch(/^pbkdf2-sha256\$1000\$[^$]+\$[^$]+$/);
    expect(stored).not.toContain('2468');
    expect(await verifyPin('2468', stored)).toBe(true);
    expect(await verifyPin('2469', stored)).toBe(false);
    expect(await hashPin('2468', new Uint8Array(16).fill(8), 1000)).not.toBe(stored);
  });

  it('rejects malformed stored values', async () => {
    for (const stored of [
      '',
      'plain',
      'md5$1$a$b',
      'pbkdf2-sha256$x$a$b',
      'pbkdf2-sha256$1$%%$%%',
    ]) {
      expect(await verifyPin('1234', stored), stored).toBe(false);
    }
    await expect(hashPin('12', salt)).rejects.toThrow();
  });

  it('locks after the idle limit', () => {
    expect(isIdleTooLong({ lastActivityMs: 0, nowMs: 14 * 60_000, afterMinutes: 15 })).toBe(false);
    expect(isIdleTooLong({ lastActivityMs: 0, nowMs: 15 * 60_000, afterMinutes: 15 })).toBe(true);
  });

  it('backs off after repeated wrong PINs', () => {
    expect(lockoutSeconds(4)).toBe(0);
    expect(lockoutSeconds(5)).toBe(30);
    expect(lockoutSeconds(6)).toBe(60);
    expect(lockoutSeconds(20)).toBe(300);
  });
});
