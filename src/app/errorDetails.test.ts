import { describe, expect, it } from 'vitest';
import { formatErrorDetails } from './errorDetails';

describe('formatErrorDetails', () => {
  it('includes the error name, message and stack', () => {
    const error = new TypeError('bad thing');
    const text = formatErrorDetails(error);
    expect(text.startsWith('TypeError: bad thing')).toBe(true);
    expect(text).toContain('errorDetails.test');
  });

  it('stringifies non-Error values', () => {
    expect(formatErrorDetails('plain')).toBe('plain');
    expect(formatErrorDetails(42)).toBe('42');
    expect(formatErrorDetails(null)).toBe('null');
  });
});
