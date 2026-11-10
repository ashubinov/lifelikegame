import { describe, expect, it } from 'vitest';
import {
  AllProvidersFailedError,
  ProviderError,
  type ChatChunk,
  type ChatRequest,
} from '@/domain/ai/chat';
import type { UsageCounters } from '@/domain/ai/routing';
import type { AiProvider } from '@/domain/ai/types';
import type { InsertUsage } from '@/db/repositories/aiRepo';
import { createRouter, type RouterDeps, type RouterEvent } from './router';
import type { ChatProvider } from './providers/types';

const NOW = new Date('2026-11-09T10:00:00.000Z');

function provider(id: string, over: Partial<AiProvider> = {}): AiProvider {
  return {
    id,
    name: id.toUpperCase(),
    kind: 'openai_compatible',
    baseUrl: `https://${id}.test/v1`,
    model: `${id}-model`,
    enabled: true,
    priority: 100,
    supportsTools: true,
    supportsJson: true,
    contextTokens: null,
    rpmLimit: null,
    rpdLimit: null,
    tpmLimit: null,
    extraHeaders: {},
    keyRef: `ai-provider-${id}`,
    cooldownUntil: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  };
}

type Behaviour = (call: number) => AsyncIterable<ChatChunk> | Error;

function fake(behaviour: Behaviour): { adapter: ChatProvider; calls: () => number } {
  let calls = 0;
  const adapter: ChatProvider = {
    chat(_request, signal) {
      calls += 1;
      const outcome = behaviour(calls);
      return (async function* () {
        await Promise.resolve();
        if (signal?.aborted) throw new ProviderError('aborted', 'cancelled');
        if (outcome instanceof Error) throw outcome;
        yield* outcome;
      })();
    },
    listModels: () => Promise.resolve([]),
    test: () => Promise.resolve({ ok: true, latencyMs: 1, supportsTools: true }),
  };
  return { adapter, calls: () => calls };
}

const answer = (text: string): AsyncIterable<ChatChunk> =>
  (async function* () {
    await Promise.resolve();
    yield { type: 'text', delta: text };
    yield { type: 'usage', tokensIn: 100, tokensOut: 20 };
    yield { type: 'finish', reason: 'stop' };
  })();

interface Setup {
  providers: AiProvider[];
  adapters: Record<string, ReturnType<typeof fake>>;
  usage?: Map<string, UsageCounters>;
  fallback?: boolean;
}

function setup(config: Setup) {
  const usageRows: InsertUsage[] = [];
  const cooldowns = new Map<string, string | null>();
  const sleeps: number[] = [];
  const deps: RouterDeps = {
    listProviders: () =>
      Promise.resolve(
        config.providers.map((p) => ({
          ...p,
          cooldownUntil: cooldowns.get(p.id) ?? p.cooldownUntil,
        })),
      ),
    usageCounters: () => Promise.resolve(config.usage ?? new Map()),
    recordUsage: (row) => {
      usageRows.push(row);
      return Promise.resolve();
    },
    setCooldown: (id, until) => {
      cooldowns.set(id, until);
      return Promise.resolve();
    },
    createProvider: (p) => {
      const found = config.adapters[p.id];
      if (!found) throw new Error(`no fake for ${p.id}`);
      return found.adapter;
    },
    now: () => NOW,
    logicalDate: () => '2026-11-09',
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    fallbackEnabled: () => config.fallback ?? true,
  };
  return { router: createRouter(deps), usageRows, cooldowns, sleeps };
}

async function run(
  router: ReturnType<typeof createRouter>,
  request: ChatRequest = { messages: [{ role: 'user', content: 'hi' }] },
  options: Parameters<ReturnType<typeof createRouter>['chat']>[1] = {},
): Promise<RouterEvent[]> {
  const events: RouterEvent[] = [];
  for await (const event of router.chat(request, options)) events.push(event);
  return events;
}

const text = (events: RouterEvent[]): string =>
  events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('');
const attempts = (events: RouterEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'attempt' ? [e.provider.id] : []));

describe('router', () => {
  it('uses the first provider by priority and records its usage', async () => {
    const a = fake(() => answer('from a'));
    const b = fake(() => answer('from b'));
    const { router, usageRows } = setup({
      providers: [provider('b', { priority: 20 }), provider('a', { priority: 10 })],
      adapters: { a, b },
    });
    const events = await run(router);
    expect(text(events)).toBe('from a');
    expect(b.calls()).toBe(0);
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]).toMatchObject({
      providerId: 'a',
      status: 'ok',
      tokensIn: 100,
      tokensOut: 20,
      logicalDate: '2026-11-09',
    });
  });

  it('falls through on 429 and rests the provider for Retry-After', async () => {
    const a = fake(() => new ProviderError('rate_limited', 'slow', { retryAfterMs: 30_000 }));
    const b = fake(() => answer('from b'));
    const { router, cooldowns, usageRows } = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a, b },
    });
    const events = await run(router);
    expect(text(events)).toBe('from b');
    expect(attempts(events)).toEqual(['a', 'b']);
    expect(events.find((e) => e.type === 'switch')).toMatchObject({ reason: 'rate_limited' });
    expect(cooldowns.get('a')).toBe('2026-11-09T10:00:30.000Z');
    expect(usageRows.map((r) => [r.providerId, r.status])).toEqual([
      ['a', 'rate_limited'],
      ['b', 'ok'],
    ]);
  });

  it('rests a provider until midnight UTC after a daily quota error', async () => {
    const a = fake(() => new ProviderError('rate_limited', 'quota', { dailyLimit: true }));
    const b = fake(() => answer('b'));
    const { router, cooldowns } = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a, b },
    });
    await run(router);
    expect(cooldowns.get('a')).toBe('2026-11-10T00:00:00.000Z');
  });

  it('skips providers that are resting or over their local quota without calling them', async () => {
    const a = fake(() => answer('a'));
    const b = fake(() => answer('b'));
    const c = fake(() => answer('c'));
    const { router } = setup({
      providers: [
        provider('a', { priority: 1, cooldownUntil: '2026-11-09T10:05:00.000Z' }),
        provider('b', { priority: 2, rpdLimit: 10 }),
        provider('c', { priority: 3 }),
      ],
      adapters: { a, b, c },
      usage: new Map([['b', { requestsLastMinute: 0, requestsToday: 10, tokensLastMinute: 0 }]]),
    });
    expect(text(await run(router))).toBe('c');
    expect([a.calls(), b.calls(), c.calls()]).toEqual([0, 0, 1]);
  });

  it('retries a server error once on the same provider, then falls through', async () => {
    const flaky = fake((call) =>
      call === 1 ? new ProviderError('server', 'oops') : answer('recovered'),
    );
    const { router, sleeps } = setup({ providers: [provider('a')], adapters: { a: flaky } });
    expect(text(await run(router))).toBe('recovered');
    expect(flaky.calls()).toBe(2);
    expect(sleeps).toEqual([1000]);

    const broken = fake(() => new ProviderError('timeout', 'slow'));
    const backup = fake(() => answer('backup'));
    const second = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a: broken, b: backup },
    });
    expect(text(await run(second.router))).toBe('backup');
    expect(broken.calls()).toBe(2);
  });

  it('does not retry auth, bad request or context errors on the same provider', async () => {
    for (const code of ['auth', 'bad_request', 'context_length'] as const) {
      const a = fake(() => new ProviderError(code, 'no'));
      const b = fake(() => answer('b'));
      const { router } = setup({
        providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
        adapters: { a, b },
      });
      expect(text(await run(router))).toBe('b');
      expect(a.calls()).toBe(1);
    }
  });

  it('restarts the answer on the next provider when the stream dies half way', async () => {
    const a = fake(() =>
      (async function* () {
        await Promise.resolve();
        yield { type: 'text', delta: 'half an ans' } satisfies ChatChunk;
        throw new ProviderError('rate_limited', 'limit', { retryAfterMs: 5000 });
      })(),
    );
    const b = fake(() => answer('complete answer'));
    const { router } = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a, b },
    });
    const events = await run(router);
    // The consumer resets at each 'attempt': only what follows the last one counts.
    const lastAttempt = events.map((e) => e.type).lastIndexOf('attempt');
    expect(text(events.slice(lastAttempt))).toBe('complete answer');
    expect(events.some((e) => e.type === 'switch')).toBe(true);
  });

  it('throws a typed error with the reason per provider when everything fails', async () => {
    const a = fake(() => new ProviderError('rate_limited', 'limit', { retryAfterMs: 90_000 }));
    const b = fake(() => new ProviderError('auth', 'bad key'));
    const { router } = setup({
      providers: [
        provider('a', { priority: 1 }),
        provider('b', { priority: 2 }),
        provider('c', { priority: 3, cooldownUntil: '2026-11-09T10:02:00.000Z' }),
      ],
      adapters: { a, b, c: fake(() => answer('never')) },
    });
    const error = await run(router).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    const failure = error as AllProvidersFailedError;
    expect(failure.noProviders).toBe(false);
    expect(failure.failures.map((f) => [f.providerId, f.code])).toEqual([
      ['c', 'cooldown'],
      ['a', 'rate_limited'],
      ['b', 'auth'],
    ]);
    expect(failure.earliestRetryAt).toBe('2026-11-09T10:01:30.000Z');
  });

  it('reports "no providers" when nothing is enabled', async () => {
    const { router } = setup({ providers: [provider('a', { enabled: false })], adapters: {} });
    const error = await run(router).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect((error as AllProvidersFailedError).noProviders).toBe(true);
  });

  it('filters by capability: a request with tools skips providers without them', async () => {
    const plain = fake(() => answer('plain'));
    const smart = fake(() => answer('smart'));
    const { router } = setup({
      providers: [
        provider('plain', { priority: 1, supportsTools: false }),
        provider('smart', { priority: 2 }),
      ],
      adapters: { plain, smart },
    });
    const request: ChatRequest = {
      messages: [{ role: 'user', content: 'hi' }],
      tools: [{ name: 'x', description: 'x', parameters: { type: 'object' } }],
    };
    expect(text(await run(router, request))).toBe('smart');
    expect(plain.calls()).toBe(0);
    const plan = await router.plan({ tools: true, json: false, promptTokens: 10 });
    expect(plan.candidates.map((c) => c.id)).toEqual(['smart']);
    expect(plan.skipped[0]).toMatchObject({ providerId: 'plain', code: 'capability' });
  });

  it('puts the preferred provider first, and stops at one when fallback is off', async () => {
    const a = fake(() => answer('a'));
    const b = fake(() => answer('b'));
    const { router } = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a, b },
    });
    expect(text(await run(router, undefined, { preferProviderId: 'b' }))).toBe('b');

    const failing = fake(() => new ProviderError('rate_limited', 'x'));
    const other = fake(() => answer('other'));
    const noFallback = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a: failing, b: other },
      fallback: false,
    });
    await expect(run(noFallback.router)).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(other.calls()).toBe(0);
  });

  it('stops without falling through when the user cancels', async () => {
    const controller = new AbortController();
    const a = fake(() => answer('a'));
    const b = fake(() => answer('b'));
    const { router } = setup({
      providers: [provider('a', { priority: 1 }), provider('b', { priority: 2 })],
      adapters: { a, b },
    });
    controller.abort();
    await expect(run(router, undefined, { signal: controller.signal })).rejects.toMatchObject({
      code: 'aborted',
    });
    expect(b.calls()).toBe(0);
  });

  it('estimates usage for providers that report none', async () => {
    const quiet = fake(() =>
      (async function* () {
        await Promise.resolve();
        yield { type: 'text', delta: 'x'.repeat(70) } satisfies ChatChunk;
      })(),
    );
    const { router, usageRows } = setup({ providers: [provider('a')], adapters: { a: quiet } });
    await run(router);
    expect(usageRows[0]?.tokensOut).toBe(20);
    expect(usageRows[0]?.tokensIn).toBeGreaterThan(0);
  });
});
