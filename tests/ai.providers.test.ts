import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TestResult } from '@/domain/ai/chat';
import { createProviderService, type AdapterConfig } from '@/services/ai/providersService';
import type { ChatProvider } from '@/services/ai/providers/types';
import { createMemorySecrets } from '@/services/ai/secrets';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;
let secrets: ReturnType<typeof createMemorySecrets>;
let adapterCalls: { config: AdapterConfig; key: string | null }[];
let testResult: TestResult;

function service() {
  return createProviderService({
    repos: h.repos,
    secrets,
    clock: h.clock,
    bus: h.bus,
    createAdapter: (config, getKey): ChatProvider => ({
      // eslint-disable-next-line require-yield
      chat: async function* () {
        await Promise.resolve();
      },
      listModels: async () => {
        const key = config.keyRef ? await getKey(config.keyRef) : null;
        adapterCalls.push({ config, key });
        return [{ id: 'm-1' }, { id: 'm-2', contextTokens: 8000 }];
      },
      test: () => Promise.resolve(testResult),
    }),
  });
}

/** Every text stored anywhere in the database, to prove a key is not in it. */
function wholeDatabase(): string {
  const tables = h.t.raw
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  return tables
    .flatMap(({ name }) =>
      (h.t.raw.prepare(`SELECT * FROM ${name}`).all() as Record<string, unknown>[]).map((row) =>
        JSON.stringify(row),
      ),
    )
    .join('\n');
}

beforeEach(() => {
  h = createHarness('2026-11-09T10:00:00.000Z');
  secrets = createMemorySecrets();
  adapterCalls = [];
  testResult = { ok: true, latencyMs: 120, supportsTools: true };
});

describe('adding a provider', () => {
  it('keeps the key in the secret store and only its name in the database', async () => {
    const provider = await service().add({
      name: 'Groq',
      baseUrl: 'https://api.groq.com/openai/v1/',
      model: 'llama-3.3-70b-versatile',
      presetId: 'groq',
      apiKey: '  gsk_SUPER_SECRET_123  ',
    });
    expect(provider.keyRef).toBe(`ai-provider-${provider.id}`);
    expect(provider.baseUrl).toBe('https://api.groq.com/openai/v1');
    expect(provider).toMatchObject({ rpmLimit: 30, rpdLimit: 1000, priority: 20 });
    expect(secrets.snapshot()).toEqual({ [`ai-provider-${provider.id}`]: 'gsk_SUPER_SECRET_123' });
    expect(wholeDatabase()).not.toContain('SUPER_SECRET');
    expect((await service().list())[0]).toMatchObject({ hasKey: true });
  });

  it('needs no key for a local server', async () => {
    const provider = await service().add({
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
      presetId: 'ollama',
    });
    expect(provider.keyRef).toBeNull();
    expect(secrets.snapshot()).toEqual({});
  });

  it('rejects a bad name, an unreadable URL and plain http to a remote host', async () => {
    await expect(service().add({ name: ' ', baseUrl: 'https://x.test/v1' })).rejects.toMatchObject({
      kind: 'empty_name',
    });
    await expect(service().add({ name: 'X', baseUrl: 'nope' })).rejects.toMatchObject({
      kind: 'bad_url',
    });
    await expect(
      service().add({ name: 'X', baseUrl: 'http://api.example.com/v1', apiKey: 'k' }),
    ).rejects.toMatchObject({
      kind: 'insecure_url',
    });
    expect(secrets.snapshot()).toEqual({});
  });

  it('leaves no orphan key when the provider cannot be saved', async () => {
    const failing = vi
      .spyOn(h.repos.ai, 'insertProvider')
      .mockRejectedValueOnce(new Error('disk full'));
    await expect(
      service().add({ name: 'X', baseUrl: 'https://x.test/v1', apiKey: 'k-1' }),
    ).rejects.toThrow('disk full');
    failing.mockRestore();
    expect(secrets.snapshot()).toEqual({});
  });

  it('appends custom providers after the recommended chain', async () => {
    await service().add({
      name: 'Gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      presetId: 'gemini',
      apiKey: 'a',
    });
    const custom = await service().add({
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'b',
    });
    const names = (await service().list()).map((p) => p.name);
    expect(names).toEqual(['Gemini', 'DeepSeek']);
    expect(custom.priority).toBeGreaterThan(10);
  });
});

describe('keys, removal and order', () => {
  it('replaces and removes a key', async () => {
    const provider = await service().add({ name: 'Local', baseUrl: 'http://localhost:1234/v1' });
    await service().setKey(provider.id, 'new-key');
    expect(secrets.snapshot()).toEqual({ [`ai-provider-${provider.id}`]: 'new-key' });
    expect((await h.repos.ai.getProvider(provider.id))?.keyRef).toBe(`ai-provider-${provider.id}`);
    await service().setKey(provider.id, null);
    expect(secrets.snapshot()).toEqual({});
    expect((await h.repos.ai.getProvider(provider.id))?.keyRef).toBeNull();
  });

  it('deleting a provider deletes its key and its usage', async () => {
    const provider = await service().add({
      name: 'Gone',
      baseUrl: 'https://x.test/v1',
      apiKey: 'k',
    });
    await h.repos.ai.insertUsage({
      providerId: provider.id,
      model: 'm',
      startedAt: h.clock.now(),
      latencyMs: 10,
      tokensIn: 1,
      tokensOut: 1,
      status: 'ok',
      logicalDate: '2026-11-09',
    });
    await service().remove(provider.id);
    expect(secrets.snapshot()).toEqual({});
    expect(await h.repos.ai.listProviders()).toEqual([]);
    expect((h.t.raw.prepare('SELECT COUNT(*) AS n FROM ai_usage').get() as { n: number }).n).toBe(
      0,
    );
  });

  it('reorders by the given list', async () => {
    const a = await service().add({ name: 'A', baseUrl: 'https://a.test/v1' });
    const b = await service().add({ name: 'B', baseUrl: 'https://b.test/v1' });
    const c = await service().add({ name: 'C', baseUrl: 'https://c.test/v1' });
    await service().reorder([c.id, a.id, b.id]);
    expect((await service().list()).map((p) => p.name)).toEqual(['C', 'A', 'B']);
  });
});

describe('testing and models', () => {
  it('remembers that tools are not supported and ends a cooldown on success', async () => {
    const provider = await service().add({
      name: 'NoTools',
      baseUrl: 'https://x.test/v1',
      apiKey: 'k',
    });
    await h.repos.ai.setCooldown(provider.id, '2026-11-09T11:00:00.000Z');
    testResult = { ok: true, latencyMs: 80, supportsTools: false };
    const result = await service().test(provider.id);
    expect(result.ok).toBe(true);
    const stored = await h.repos.ai.getProvider(provider.id);
    expect(stored).toMatchObject({ supportsTools: false, cooldownUntil: null });
  });

  it('keeps everything as it was when the test fails', async () => {
    const provider = await service().add({
      name: 'Broken',
      baseUrl: 'https://x.test/v1',
      apiKey: 'k',
    });
    testResult = {
      ok: false,
      latencyMs: 30,
      supportsTools: null,
      error: { code: 'auth', message: 'bad key' },
    };
    expect((await service().test(provider.id)).ok).toBe(false);
    expect((await h.repos.ai.getProvider(provider.id))?.supportsTools).toBe(true);
  });

  it('lists models of a saved provider and of a draft with the typed key', async () => {
    const provider = await service().add({
      name: 'Saved',
      baseUrl: 'https://x.test/v1',
      apiKey: 'stored-key',
    });
    expect((await service().listModels(provider.id)).map((m) => m.id)).toEqual(['m-1', 'm-2']);
    expect(adapterCalls.at(-1)?.key).toBe('stored-key');

    await service().probe({ baseUrl: 'https://y.test/v1', apiKey: 'typed-key' });
    expect(adapterCalls.at(-1)?.key).toBe('typed-key');
    expect(secrets.snapshot()).toEqual({ [`ai-provider-${provider.id}`]: 'stored-key' }); // the draft key is not stored
  });
});

describe('usage accounting', () => {
  it('summarises requests, tokens, latency and the last error, and resets today', async () => {
    const provider = await service().add({ name: 'Counted', baseUrl: 'https://x.test/v1' });
    const log = (status: string, ago: number, latency: number | null) =>
      h.repos.ai.insertUsage({
        providerId: provider.id,
        model: 'm',
        startedAt: new Date(h.clock.now().getTime() - ago),
        latencyMs: latency,
        tokensIn: 100,
        tokensOut: 50,
        status,
        logicalDate: '2026-11-09',
      });
    await log('ok', 30_000, 200);
    await log('ok', 20 * 60_000, 400);
    await log('rate_limited', 10_000, null);

    const counters = (await h.repos.ai.usageCounters(h.clock.now())).get(provider.id);
    expect(counters).toEqual({ requestsLastMinute: 2, requestsToday: 3, tokensLastMinute: 300 });

    const summary = (await service().usage()).get(provider.id);
    expect(summary).toMatchObject({
      requestsToday: 3,
      tokensInToday: 300,
      tokensOutToday: 150,
      avgLatencyMs: 300,
      lastError: { status: 'rate_limited' },
    });

    await h.repos.ai.setCooldown(provider.id, '2026-11-09T12:00:00.000Z');
    await service().resetCounters(provider.id);
    expect((await h.repos.ai.usageCounters(h.clock.now())).size).toBe(0);
    expect((await h.repos.ai.getProvider(provider.id))?.cooldownUntil).toBeNull();
  });
});

describe('conversations, messages and memory', () => {
  it('stores a conversation with its mode and keeps messages in order', async () => {
    const conversation = await h.repos.ai.insertConversation({
      mode: 'goal_interview',
      contextType: 'goal',
      contextId: 'g-1',
    });
    await h.repos.ai.insertMessage({
      conversationId: conversation.id,
      role: 'user',
      content: 'one',
    });
    await h.repos.ai.insertMessage({
      conversationId: conversation.id,
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'c1', name: 'list_goals', arguments: '{}' }],
      model: 'm',
      promptVersion: 1,
    });
    await h.repos.ai.insertMessage({
      conversationId: conversation.id,
      role: 'tool',
      content: '[]',
      toolCallId: 'c1',
    });
    await h.repos.ai.insertMessage({
      conversationId: conversation.id,
      role: 'assistant',
      content: 'two',
    });

    expect(await h.repos.ai.getConversation(conversation.id)).toMatchObject({
      mode: 'goal_interview',
      contextType: 'goal',
    });
    const messages = await h.repos.ai.listMessages(conversation.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(messages[1]?.toolCalls?.[0]?.name).toBe('list_goals');

    await h.repos.ai.deleteMessagesFrom(conversation.id, messages[2]?.id ?? '');
    expect((await h.repos.ai.listMessages(conversation.id)).map((m) => m.role)).toEqual([
      'user',
      'assistant',
    ]);

    await h.repos.ai.updateConversation(conversation.id, { archived: true });
    expect(await h.repos.ai.listConversations()).toEqual([]);
    expect(await h.repos.ai.listConversations({ archived: true })).toHaveLength(1);
    await h.repos.ai.deleteConversation(conversation.id);
    expect(
      (h.t.raw.prepare('SELECT COUNT(*) AS n FROM ai_messages').get() as { n: number }).n,
    ).toBe(0);
  });

  it('keeps a single memory row', async () => {
    expect(await h.repos.ai.getMemory()).toBe('');
    await h.repos.ai.setMemory('a');
    await h.repos.ai.setMemory('b');
    expect(await h.repos.ai.getMemory()).toBe('b');
  });
});
