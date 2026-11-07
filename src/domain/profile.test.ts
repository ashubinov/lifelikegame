import { describe, expect, it } from 'vitest';
import { hueFromString, profileInitials, profilePatchSchema } from './profile';

describe('profileInitials', () => {
  it('takes the first letters of up to two words, in upper case', () => {
    expect(profileInitials('Анна Петрова')).toBe('АП');
    expect(profileInitials('bob')).toBe('B');
    expect(profileInitials('  john   ronald  tolkien ')).toBe('JR');
  });

  it('returns an empty string for a blank name', () => {
    expect(profileInitials('')).toBe('');
    expect(profileInitials('   ')).toBe('');
  });

  it('handles astral symbols without splitting surrogate pairs', () => {
    expect(profileInitials('😀 Smile')).toBe('😀S');
  });

  it('keeps multi-codepoint emoji and combining marks whole', () => {
    expect(profileInitials('👩‍💻 Dev')).toBe('👩‍💻D');
    expect(profileInitials('émile')).toBe('É');
  });
});

describe('hueFromString', () => {
  it('is deterministic and within 0..359', () => {
    expect(hueFromString('Анна')).toBe(hueFromString('Анна'));
    for (const name of ['', 'a', 'Bob', 'Очень длинное имя пользователя']) {
      const hue = hueFromString(name);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });

  it('differs for different names (usually)', () => {
    expect(hueFromString('Anna')).not.toBe(hueFromString('Boris'));
  });
});

describe('profilePatchSchema', () => {
  it('accepts a partial patch and trims the name', () => {
    expect(profilePatchSchema.parse({ displayName: '  Анна  ' })).toEqual({ displayName: 'Анна' });
  });

  it('rejects unknown fields and out-of-range values', () => {
    expect(() => profilePatchSchema.parse({ id: 'x' })).toThrow();
    expect(() => profilePatchSchema.parse({ freezeTokens: 4 })).toThrow();
    expect(() =>
      profilePatchSchema.parse({ showcaseAchievementIds: Array(7).fill('a') }),
    ).toThrow();
    expect(() => profilePatchSchema.parse({ displayName: 'x'.repeat(61) })).toThrow();
  });
});
