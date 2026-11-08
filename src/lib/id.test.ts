import { describe, expect, it } from 'vitest';
import { newId } from './id';

describe('newId', () => {
  it('returns unique, well-formed UUID v7 values', () => {
    const ids = new Set(Array.from({ length: 500 }, () => newId()));
    expect(ids.size).toBe(500);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('sorts by time when given different instants', () => {
    const early = newId(new Date('2026-11-07T10:00:00.000Z'));
    const late = newId(new Date('2026-11-07T10:00:00.001Z'));
    expect(early < late).toBe(true);
  });

  it('keeps creation order for ids made within the same millisecond', () => {
    const now = new Date('2026-11-07T10:00:00.000Z');
    const ids = Array.from({ length: 200 }, () => newId(now));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
