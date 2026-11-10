import { describe, expect, it } from 'vitest';
import { ProviderError } from './chat';
import {
  cooldownUntil,
  earliestRetry,
  looksLikeDailyLimit,
  nextUtcMidnight,
  parseRetryAfter,
  parseRetryHint,
  selectCandidates,
  type RouterProvider,
  type UsageCounters,
} from './routing';

const NOW = new Date('2026-11-09T10:00:00.000Z');

function provider(id: string, over: Partial<RouterProvider> = {}): RouterProvider {
  return {
    id,
    name: id,
    enabled: true,
    priority: 100,
    supportsTools: true,
    supportsJson: true,
    contextTokens: null,
    rpmLimit: null,
    rpdLimit: null,
    tpmLimit: null,
    cooldownUntil: null,
    ...over,
  };
}

const needs = { tools: false, json: false, promptTokens: 1000 };
const ids = (list: RouterProvider[]): string[] => list.map((p) => p.id);

describe('selectCandidates', () => {
  it('keeps enabled providers in priority order', () => {
    const { candidates } = selectCandidates(
      [
        provider('c', { priority: 30 }),
        provider('a', { priority: 10 }),
        provider('x', { enabled: false }),
        provider('b', { priority: 20 }),
      ],
      new Map(),
      needs,
      NOW,
    );
    expect(ids(candidates)).toEqual(['a', 'b', 'c']);
  });

  it('filters by capability and context size and says why', () => {
    const result = selectCandidates(
      [
        provider('no-tools', { supportsTools: false }),
        provider('small', { contextTokens: 500 }),
        provider('ok', { contextTokens: 8000 }),
      ],
      new Map(),
      { tools: true, json: false, promptTokens: 1000 },
      NOW,
    );
    expect(ids(result.candidates)).toEqual(['ok']);
    expect(result.skipped.map((s) => [s.providerId, s.code])).toEqual([
      ['no-tools', 'capability'],
      ['small', 'capability'],
    ]);
  });

  it('requires JSON support only when asked', () => {
    const list = [provider('plain', { supportsJson: false })];
    expect(ids(selectCandidates(list, new Map(), needs, NOW).candidates)).toEqual(['plain']);
    expect(
      selectCandidates(list, new Map(), { ...needs, json: true }, NOW).candidates,
    ).toHaveLength(0);
  });

  it('skips providers that are resting and reports when they return', () => {
    const until = '2026-11-09T10:05:00.000Z';
    const result = selectCandidates(
      [
        provider('rest', { cooldownUntil: until }),
        provider('over', { cooldownUntil: '2026-11-09T09:00:00.000Z' }),
      ],
      new Map(),
      needs,
      NOW,
    );
    expect(ids(result.candidates)).toEqual(['over']);
    expect(result.skipped[0]).toMatchObject({
      providerId: 'rest',
      code: 'cooldown',
      retryAt: until,
    });
  });

  it('skips providers whose local counters are exhausted', () => {
    const usage = new Map<string, UsageCounters>([
      ['rpm', { requestsLastMinute: 30, requestsToday: 5, tokensLastMinute: 0 }],
      ['rpd', { requestsToday: 1000, requestsLastMinute: 0, tokensLastMinute: 0 }],
      ['tpm', { requestsLastMinute: 1, requestsToday: 1, tokensLastMinute: 5500 }],
      ['fine', { requestsLastMinute: 1, requestsToday: 1, tokensLastMinute: 10 }],
    ]);
    const result = selectCandidates(
      [
        provider('rpm', { rpmLimit: 30 }),
        provider('rpd', { rpdLimit: 1000 }),
        provider('tpm', { tpmLimit: 6000 }),
        provider('fine', { rpmLimit: 30, rpdLimit: 1000, tpmLimit: 6000 }),
      ],
      usage,
      needs,
      NOW,
    );
    expect(ids(result.candidates)).toEqual(['fine']);
    expect(result.skipped.map((s) => s.code)).toEqual(['quota', 'quota', 'quota']);
    expect(result.skipped.find((s) => s.providerId === 'rpd')?.retryAt).toBe(nextUtcMidnight(NOW));
  });
});

describe('cooldownUntil', () => {
  it('honours Retry-After', () => {
    const error = new ProviderError('rate_limited', 'slow down', { retryAfterMs: 20_000 });
    expect(cooldownUntil(error, NOW)).toBe('2026-11-09T10:00:20.000Z');
  });

  it('rests until the next UTC midnight for a daily quota', () => {
    const error = new ProviderError('rate_limited', 'quota', { dailyLimit: true });
    expect(cooldownUntil(error, NOW)).toBe('2026-11-10T00:00:00.000Z');
  });

  it('defaults to a minute and caps absurd hints', () => {
    expect(cooldownUntil(new ProviderError('rate_limited', 'x'), NOW)).toBe(
      '2026-11-09T10:01:00.000Z',
    );
    const huge = new ProviderError('rate_limited', 'x', { retryAfterMs: 10 * 24 * 3_600_000 });
    expect(cooldownUntil(huge, NOW)).toBe('2026-11-10T10:00:00.000Z');
  });
});

describe('parsing hints', () => {
  it('reads Retry-After seconds and dates', () => {
    expect(parseRetryAfter('30', NOW)).toBe(30_000);
    expect(parseRetryAfter('1.5', NOW)).toBe(1500);
    expect(parseRetryAfter('Mon, 09 Nov 2026 10:00:45 GMT', NOW)).toBe(45_000);
    expect(parseRetryAfter('soon', NOW)).toBeUndefined();
    expect(parseRetryAfter(null, NOW)).toBeUndefined();
  });

  it('reads waits out of messages', () => {
    expect(parseRetryHint('Rate limit reached. Please try again in 2m30.5s.')).toBe(150_500);
    expect(parseRetryHint('Please retry after 20 seconds')).toBe(20_000);
    expect(parseRetryHint('try again in 350ms')).toBe(350);
    expect(parseRetryHint('Too many requests')).toBeUndefined();
  });

  it('recognises daily limits', () => {
    expect(looksLikeDailyLimit('Rate limit reached for requests per day (RPD): Limit 1000')).toBe(
      true,
    );
    expect(looksLikeDailyLimit('free-models-per-day exceeded')).toBe(true);
    expect(looksLikeDailyLimit('Rate limit reached for requests per minute')).toBe(false);
  });
});

describe('earliestRetry', () => {
  it('picks the smallest time', () => {
    const base = { providerId: 'p', providerName: 'p', code: 'cooldown' as const, message: '' };
    expect(
      earliestRetry([
        { ...base, retryAt: '2026-11-09T12:00:00.000Z' },
        { ...base, retryAt: '2026-11-09T10:30:00.000Z' },
        { ...base },
      ]),
    ).toBe('2026-11-09T10:30:00.000Z');
    expect(earliestRetry([{ ...base }])).toBeNull();
  });
});
