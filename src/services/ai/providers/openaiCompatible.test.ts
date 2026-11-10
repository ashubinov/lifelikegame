import { describe, expect, it } from 'vitest';
import { ProviderError, describeTestError } from '@/domain/ai/chat';
import { collectChat } from '../collect';
import {
  buildBody,
  createOpenAiCompatibleProvider,
  errorMessage,
  joinUrl,
  mapHttpError,
  modelsUrl,
} from './openaiCompatible';
import { sseData } from './sse';
import type { HttpFetch } from './types';

const NOW = new Date('2026-11-09T10:00:00.000Z');
const encoder = new TextEncoder();

function sseResponse(events: string[], init: ResponseInit = {}, split = 17): Response {
  const text = events.map((event) => `data: ${event}\n\n`).join('');
  const bytes = encoder.encode(text);
  // Deliver in small pieces so events are split across network chunks.
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += split) controller.enqueue(bytes.slice(i, i + split));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
    ...init,
  });
}

const jsonResponse = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

function provider(
  over: Partial<Parameters<typeof createOpenAiCompatibleProvider>[0]['provider']> = {},
) {
  return {
    id: 'p1',
    baseUrl: 'https://api.example.com/v1/',
    model: 'test-model',
    extraHeaders: {},
    keyRef: 'ai-provider-p1',
    ...over,
  };
}

function build(fetchImpl: HttpFetch, over: Partial<Parameters<typeof provider>[0]> = {}) {
  return createOpenAiCompatibleProvider({
    provider: provider(over),
    fetch: fetchImpl,
    getKey: () => Promise.resolve('sk-secret'),
    now: () => NOW,
    firstByteTimeoutMs: 2000,
    idleTimeoutMs: 2000,
  });
}

describe('sseData', () => {
  it('reassembles events split across chunks and ignores comments', async () => {
    const response = sseResponse([': ping', '{"a":1}', '[DONE]'].map((e) => e.replace(/^: /, '')));
    const out: string[] = [];
    for await (const data of sseData(response.body as ReadableStream<Uint8Array>)) out.push(data);
    expect(out).toEqual(['ping', '{"a":1}', '[DONE]']);
  });
});

/** A response that only ever sends SSE comments, like a queued OpenRouter request. */
function keepAliveOnly(signal?: AbortSignal | null): Response {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': OPENROUTER PROCESSING\n\n'));
        } catch {
          // the stream was already closed
        }
      }, 5);
      signal?.addEventListener('abort', () => {
        clearInterval(timer);
        controller.error(new Error('Request cancelled'));
      });
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('sseData activity', () => {
  it('reports events, not comment-only chunks', async () => {
    const raw = [': keep-alive\n\n', ': keep-alive\n\n', 'data: {"a":1}\n\n', ': again\n\n'];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of raw) controller.enqueue(encoder.encode(piece));
        controller.close();
      },
    });
    let seen = 0;
    const out: string[] = [];
    for await (const data of sseData(body, () => {
      seen += 1;
    }))
      out.push(data);
    expect(out).toEqual(['{"a":1}']);
    expect(seen).toBe(1);
  });
});

describe('streaming chat', () => {
  it("turns a reasoning model's thinking into progress chunks, apart from the answer", async () => {
    const adapter = build(() =>
      Promise.resolve(
        sseResponse([
          JSON.stringify({ choices: [{ delta: { reasoning: 'Let me think' } }] }),
          JSON.stringify({ choices: [{ delta: { reasoning_content: ' about it' } }] }),
          JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] }),
          '[DONE]',
        ]),
      ),
    );
    const chunks: string[] = [];
    for await (const chunk of adapter.chat({ messages: [{ role: 'user', content: 'hi' }] })) {
      chunks.push(
        chunk.type === 'finish' ? 'finish' : `${chunk.type}:${'delta' in chunk ? chunk.delta : ''}`,
      );
    }
    expect(chunks).toEqual(['reasoning:Let me think', 'reasoning: about it', 'text:Done.']);
  });

  it('gives up on a request that only sends keep-alive comments', async () => {
    const adapter = createOpenAiCompatibleProvider({
      provider: provider(),
      fetch: (_url, init) => Promise.resolve(keepAliveOnly(init?.signal)),
      getKey: () => Promise.resolve('sk-secret'),
      now: () => NOW,
      firstByteTimeoutMs: 60,
      idleTimeoutMs: 60,
    });
    await expect(
      collectChat(adapter.chat({ messages: [{ role: 'user', content: 'hi' }] })),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('streams text and reports usage', async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const fetchImpl: HttpFetch = (url, init) => {
      seen = { url, init };
      return Promise.resolve(
        sseResponse([
          JSON.stringify({ choices: [{ delta: { content: 'При' } }] }),
          JSON.stringify({ choices: [{ delta: { content: 'вет' } }] }),
          JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
          JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } }),
          '[DONE]',
        ]),
      );
    };
    const result = await collectChat(
      build(fetchImpl).chat({
        messages: [{ role: 'user', content: 'hi' }],
        temperature: 0.4,
        maxTokens: 100,
      }),
    );
    expect(result).toMatchObject({
      content: 'Привет',
      tokensIn: 12,
      tokensOut: 3,
      finishReason: 'stop',
    });
    expect(seen?.url).toBe('https://api.example.com/v1/chat/completions');
    const headers = seen?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-secret');
    const body = JSON.parse(seen?.init?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: 'test-model',
      stream: true,
      temperature: 0.4,
      max_tokens: 100,
    });
  });

  it('assembles tool calls streamed in fragments', async () => {
    const fetchImpl: HttpFetch = () =>
      Promise.resolve(
        sseResponse([
          JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: 'call_a', function: { name: 'list_goals', arguments: '' } },
                  ],
                },
              },
            ],
          }),
          JSON.stringify({
            choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"stat' } }] } }],
          }),
          JSON.stringify({
            choices: [
              { delta: { tool_calls: [{ index: 0, function: { arguments: 'us":"active"}' } }] } },
            ],
          }),
          JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 1, id: 'call_b', function: { name: 'get_overview', arguments: '{}' } },
                  ],
                },
              },
            ],
          }),
          '[DONE]',
        ]),
      );
    const result = await collectChat(build(fetchImpl).chat({ messages: [] }));
    expect(result.toolCalls).toEqual([
      { id: 'call_a', name: 'list_goals', arguments: '{"status":"active"}' },
      { id: 'call_b', name: 'get_overview', arguments: '{}' },
    ]);
  });

  it('copes with tool calls that arrive without an index (Gemini)', async () => {
    const fetchImpl: HttpFetch = () =>
      Promise.resolve(
        sseResponse([
          JSON.stringify({
            choices: [
              { delta: { tool_calls: [{ id: 'c1', function: { name: 'a', arguments: '{}' } }] } },
            ],
          }),
          JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [{ id: 'c2', function: { name: 'b', arguments: '{"x":1}' } }],
                },
              },
            ],
          }),
        ]),
      );
    const result = await collectChat(build(fetchImpl).chat({ messages: [] }));
    expect(result.toolCalls.map((c) => [c.id, c.name, c.arguments])).toEqual([
      ['c1', 'a', '{}'],
      ['c2', 'b', '{"x":1}'],
    ]);
  });

  it('reads a non-streamed answer when streaming is off', async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: HttpFetch = (_url, init) => {
      body = JSON.parse(init?.body as string) as Record<string, unknown>;
      return Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: {
                content: 'ok',
                tool_calls: [{ id: 't', function: { name: 'x', arguments: '{"a":1}' } }],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 2 },
        }),
      );
    };
    const result = await collectChat(
      build(fetchImpl).chat({ messages: [], stream: false, jsonMode: true }),
    );
    expect(body).toMatchObject({ stream: false, response_format: { type: 'json_object' } });
    expect(result).toMatchObject({ content: 'ok', tokensIn: 5, tokensOut: 2 });
    expect(result.toolCalls[0]?.arguments).toBe('{"a":1}');
  });

  it('turns an error inside the stream into a typed error', async () => {
    const fetchImpl: HttpFetch = () =>
      Promise.resolve(
        sseResponse([
          JSON.stringify({
            error: { code: 429, message: 'Rate limit reached, try again in 20 seconds' },
          }),
        ]),
      );
    await expect(collectChat(build(fetchImpl).chat({ messages: [] }))).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterMs: 20_000,
    });
  });
});

describe('errors', () => {
  const failWith =
    (status: number, body: unknown, headers: Record<string, string> = {}): HttpFetch =>
    () =>
      Promise.resolve(jsonResponse(body, status, headers));

  it.each([
    [429, { error: { message: 'slow down' } }, { 'retry-after': '12' }, 'rate_limited'],
    [401, { error: { message: 'bad key' } }, {}, 'auth'],
    [403, 'forbidden', {}, 'auth'],
    [400, { error: { message: 'tools are not supported' } }, {}, 'bad_request'],
    [
      400,
      { error: { message: "This model's maximum context length is 8192 tokens" } },
      {},
      'context_length',
    ],
    [400, { error: { message: 'blocked by the safety filter' } }, {}, 'content_filtered'],
    [503, { error: { message: 'overloaded' } }, {}, 'server'],
    [504, 'gateway timeout', {}, 'timeout'],
  ])('maps HTTP %s to %s', async (status, body, headers, code) => {
    await expect(
      collectChat(build(failWith(status, body, headers)).chat({ messages: [] })),
    ).rejects.toMatchObject({
      code,
    });
  });

  it('reads Retry-After and spots daily quotas', async () => {
    const error = await collectChat(
      build(
        failWith(
          429,
          { error: { message: 'Rate limit reached for requests per day (RPD)' } },
          { 'retry-after': '3600' },
        ),
      ).chat({ messages: [] }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({
      code: 'rate_limited',
      retryAfterMs: 3_600_000,
      dailyLimit: true,
    });
  });

  it('reports network failures, cancellation and a missing key', async () => {
    const down: HttpFetch = () => Promise.reject(new TypeError('connection refused'));
    await expect(collectChat(build(down).chat({ messages: [] }))).rejects.toMatchObject({
      code: 'network',
    });

    const controller = new AbortController();
    const hang: HttpFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const pending = collectChat(build(hang).chat({ messages: [] }, controller.signal));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });

    const noKey = createOpenAiCompatibleProvider({
      provider: provider(),
      fetch: () => Promise.resolve(jsonResponse({})),
      getKey: () => Promise.resolve(null),
    });
    await expect(collectChat(noKey.chat({ messages: [] }))).rejects.toMatchObject({ code: 'auth' });
  });

  it('times out when the provider stays silent', async () => {
    const hang: HttpFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const slow = createOpenAiCompatibleProvider({
      provider: provider(),
      fetch: hang,
      getKey: () => Promise.resolve('k'),
      firstByteTimeoutMs: 20,
    });
    await expect(collectChat(slow.chat({ messages: [] }))).rejects.toMatchObject({
      code: 'timeout',
    });
  });

  it('does not send an Authorization header to a keyless (local) provider', async () => {
    let headers: Record<string, string> = {};
    const fetchImpl: HttpFetch = (_url, init) => {
      headers = init?.headers as Record<string, string>;
      return Promise.resolve(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    };
    await collectChat(
      build(fetchImpl, { keyRef: null, extraHeaders: { 'X-Title': 'LifeLikeGame' } }).chat({
        messages: [],
        stream: false,
      }),
    );
    expect(headers.Authorization).toBeUndefined();
    expect(headers['X-Title']).toBe('LifeLikeGame');
  });
});

describe('listModels', () => {
  it('reads OpenAI, Gemini and bare-array shapes and strips the models/ prefix', async () => {
    const fromData = build(() =>
      Promise.resolve(
        jsonResponse({
          data: [
            { id: 'models/gemini-flash', inputTokenLimit: 1_000_000 },
            { id: 'b' },
            { id: 'b' },
          ],
        }),
      ),
    );
    expect(await fromData.listModels()).toEqual([
      { id: 'b' },
      { id: 'gemini-flash', contextTokens: 1_000_000 },
    ]);
    const bare = build(() =>
      Promise.resolve(jsonResponse([{ id: 'openai/gpt-4.1', limits: { max_input_tokens: 8000 } }])),
    );
    expect(await bare.listModels()).toEqual([{ id: 'openai/gpt-4.1', contextTokens: 8000 }]);
  });

  it('maps a bad key to an auth error', async () => {
    const bad = build(() => Promise.resolve(jsonResponse({ error: { message: 'no' } }, 401)));
    await expect(bad.listModels()).rejects.toMatchObject({ code: 'auth' });
  });
});

describe('test()', () => {
  it('measures latency and probes tool support', async () => {
    let calls = 0;
    const fetchImpl: HttpFetch = (_url, init) => {
      calls += 1;
      const body = JSON.parse(init?.body as string) as { tools?: unknown };
      if (body.tools)
        return Promise.resolve(jsonResponse({ error: { message: 'tools unsupported' } }, 400));
      return Promise.resolve(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    };
    const result = await build(fetchImpl).test();
    expect(calls).toBe(2);
    expect(result).toMatchObject({ ok: true, supportsTools: false });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports tools support, and failures with their code', async () => {
    const ok = await build(() =>
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'ok' } }] })),
    ).test();
    expect(ok).toMatchObject({ ok: true, supportsTools: true });
    const failed = await build(() =>
      Promise.resolve(jsonResponse({ error: { message: 'bad key' } }, 401)),
    ).test();
    expect(failed).toMatchObject({ ok: false, error: { code: 'auth', status: 401 } });
    expect(describeTestError(failed.error!)).toBe('auth · HTTP 401 · bad key');
  });

  it('words a failure without a status or a message', () => {
    expect(describeTestError({ code: 'network', message: '' })).toBe('network');
    expect(describeTestError({ code: 'timeout', message: ' no answer ' })).toBe(
      'timeout · no answer',
    );
  });
});

describe('helpers', () => {
  it('joins urls and finds model catalogs', () => {
    expect(joinUrl('https://a.b/v1/', '/chat/completions')).toBe('https://a.b/v1/chat/completions');
    expect(modelsUrl('https://models.github.ai/inference')).toBe(
      'https://models.github.ai/catalog/models',
    );
    expect(modelsUrl('https://api.groq.com/openai/v1')).toBe(
      'https://api.groq.com/openai/v1/models',
    );
  });

  it('extracts readable error messages', () => {
    expect(errorMessage('{"error":{"message":"nope"}}')).toBe('nope');
    expect(errorMessage('[{"error":{"message":"in array"}}]')).toBe('in array');
    expect(errorMessage('{"message":"top"}')).toBe('top');
    expect(errorMessage('plain text')).toBe('plain text');
    expect(errorMessage('')).toBe('');
    expect(mapHttpError(418, '', null, NOW).code).toBe('bad_request');
  });

  it('puts tool calls and results in the OpenAI wire format', () => {
    const body = buildBody(
      {
        messages: [
          { role: 'system', content: 's' },
          { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'f', arguments: '{}' }] },
          { role: 'tool', content: '{"ok":true}', toolCallId: 'c1' },
        ],
        tools: [{ name: 'f', description: 'd', parameters: { type: 'object' } }],
      },
      'm',
      true,
    );
    expect(body.messages).toEqual([
      { role: 'system', content: 's' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' },
    ]);
    expect(body.tools).toEqual([
      {
        type: 'function',
        function: { name: 'f', description: 'd', parameters: { type: 'object' } },
      },
    ]);
  });
});
