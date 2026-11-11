/**
 * App lock PIN (docs/features/settings.md "Privacy & security"). The PIN never leaves the device
 * and is never stored: only a salted PBKDF2-SHA-256 hash, kept in the Windows Credential Manager
 * (CLAUDE.md rule 8), not in SQLite. The lock is a privacy screen for a shared computer, not
 * encryption: the database itself stays readable to anyone with access to the user's files.
 *
 * Pure apart from WebCrypto (deterministic for a given salt); the salt comes from the caller.
 */

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 8;
export const PIN_ITERATIONS = 210_000;
const ALGORITHM = 'pbkdf2-sha256';

/** 4–8 ASCII digits. */
export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${String(PIN_MIN_LENGTH)},${String(PIN_MAX_LENGTH)}}$`).test(pin);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>`. */
export async function hashPin(
  pin: string,
  salt: Uint8Array,
  iterations = PIN_ITERATIONS,
): Promise<string> {
  if (!isValidPin(pin)) throw new RangeError('invalid PIN');
  const hash = await derive(pin, salt, iterations);
  return `${ALGORITHM}$${String(iterations)}$${toBase64(salt)}$${toBase64(hash)}`;
}

/** Constant-time comparison of two byte arrays of the same length. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== ALGORITHM) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10_000_000) return false;
  if (!isValidPin(pin)) return false;
  try {
    const salt = fromBase64(parts[2] ?? '');
    const expected = fromBase64(parts[3] ?? '');
    return sameBytes(await derive(pin, salt, iterations), expected);
  } catch {
    return false;
  }
}

/** Lock after this much inactivity (the `privacy.lock_after_minutes` setting). */
export function isIdleTooLong(args: {
  lastActivityMs: number;
  nowMs: number;
  afterMinutes: number;
}): boolean {
  return args.nowMs - args.lastActivityMs >= args.afterMinutes * 60_000;
}

/** Wrong-PIN back-off: free attempts first, then a growing pause (seconds). */
export const FREE_ATTEMPTS = 5;
export function lockoutSeconds(failedAttempts: number): number {
  if (failedAttempts < FREE_ATTEMPTS) return 0;
  return Math.min(300, 30 * 2 ** (failedAttempts - FREE_ATTEMPTS));
}
