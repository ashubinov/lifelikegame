/**
 * The generic adapter for OpenAI-compatible `POST {base_url}/chat/completions` endpoints
 * (docs/ai/providers.md): Bearer auth, SSE streaming, tool calls (streamed in fragments), JSON mode,
 * the model list, a connection test, and a mapping of every failure to a `ProviderError`.
 *
 * The API key is read right before a request and kept only in a local variable.
 */
import { z } from 'zod';
import {
  ProviderError,
  type ChatChunk,
  type ChatMessage,
  type ChatRequest,
  type ModelInfo,
  type TestResult,
} from '@/domain/ai/chat';
import { looksLikeDailyLimit, parseRetryAfter, parseRetryHint } from '@/domain/ai/routing';
import type { AiProvider } from '@/domain/ai/types';
import { sseData } from './sse';
import type { ChatProvider, HttpFetch, KeyReader } from './types';

export const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 60_000;
export const DEFAULT_IDLE_TIMEOUT_MS = 45_000;

type ProviderConfig = Pick<AiProvider, 'id' | 'baseUrl' | 'model' | 'extraHeaders' | 'keyRef'>;

export interface OpenAiProviderDeps {
  provider: ProviderConfig;
  fetch: HttpFetch;
  getKey: KeyReader;
  now?: () => Date;
  firstByteTimeoutMs?: number;
  idleTimeoutMs?: number;
}

// ---- URLs ------------------------------------------------------------------------------------

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Where a provider lists its models. GitHub Models keeps its catalog outside the inference URL. */
export function modelsUrl(baseUrl: string): string {
  try {
    if (new URL(baseUrl).hostname === 'models.github.ai') {
      return 'https://models.github.ai/catalog/models';
    }
  } catch {
    // fall through to the standard location
  }
  return joinUrl(baseUrl, 'models');
}

// ---- Errors --------------------------------------------------------------------------------------

const CONTEXT_HINT =
  /context[_ ]length|maximum context|context window|too many tokens|token limit|reduce the length|prompt is too long|exceeds the (?:maximum|model)/i;
const FILTER_HINT = /content[_ ]filter|safety|blocked|moderation|policy violation/i;

/** Maps an HTTP failure to a typed error (docs/ai/providers.md "Errors are mapped…"). */
export function mapHttpError(
  status: number,
  bodyText: string,
  retryAfterHeader: string | null,
  now: Date,
): ProviderError {
  const message = errorMessage(bodyText) || `HTTP ${String(status)}`;
  const details = { status };
  if (status === 429) {
    const retryAfterMs = parseRetryAfter(retryAfterHeader, now) ?? parseRetryHint(message);
    return new ProviderError('rate_limited', message, {
      ...details,
      retryAfterMs,
      dailyLimit: looksLikeDailyLimit(message),
    });
  }
  if (status === 401 || status === 402 || status === 403) {
    return new ProviderError('auth', message, details);
  }
  if (status === 413) return new ProviderError('context_length', message, details);
  if (status === 400 || status === 404 || status === 422) {
    if (CONTEXT_HINT.test(message)) return new ProviderError('context_length', message, details);
    if (FILTER_HINT.test(message)) return new ProviderError('content_filtered', message, details);
    return new ProviderError('bad_request', message, details);
  }
  if (status === 408 || status === 504) return new ProviderError('timeout', message, details);
  if (status >= 500) return new ProviderError('server', message, details);
  return new ProviderError('bad_request', message, details);
}

/** The human text of an error body: `{error:{message}}`, `{message}`, `[{error:{message}}]` or plain text. */
export function errorMessage(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return '';
  try {
    const json: unknown = JSON.parse(trimmed);
    const first = Array.isArray(json) ? (json[0] as unknown) : json;
    if (first && typeof first === 'object') {
      const record = first as Record<string, unknown>;
      const error = record.error;
      if (typeof error === 'string') return error;
      if (error && typeof error === 'object') {
        const inner = error as Record<string, unknown>;
        if (typeof inner.message === 'string') return inner.message;
      }
      if (typeof record.message === 'string') return record.message;
    }
  } catch {
    // not JSON: use the text itself
  }
  return trimmed.slice(0, 500);
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
}

// ---- Response shapes --------------------------------------------------------------------------

const contentSchema = z.union([
  z.string(),
  z.array(z.object({ type: z.string().optional(), text: z.string().optional() })),
]);

const toolCallDelta = z.object({
  index: z.number().int().optional(),
  id: z.string().nullish(),
  function: z
    .object({
      name: z.string().nullish(),
      arguments: z.union([z.string(), z.record(z.string(), z.unknown())]).nullish(),
    })
    .optional(),
});

const messagePart = z.object({
  content: contentSchema.nullish(),
  // OpenRouter sends `reasoning`, DeepSeek and Kimi `reasoning_content`.
  reasoning: z.string().nullish(),
  reasoning_content: z.string().nullish(),
  tool_calls: z.array(toolCallDelta).nullish(),
});

const completionChunk = z.object({
  choices: z
    .array(
      z.object({
        delta: messagePart.optional(),
        message: messagePart.optional(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
    })
    .nullish(),
  error: z.unknown().optional(),
});

const modelList = z.union([
  z.object({ data: z.array(z.unknown()) }),
  z.object({ models: z.array(z.unknown()) }),
  z.array(z.unknown()),
]);

const modelEntry = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  context_length: z.number().optional(),
  context_window: z.number().optional(),
  max_context_length: z.number().optional(),
  inputTokenLimit: z.number().optional(),
  limits: z.object({ max_input_tokens: z.number().optional() }).optional(),
});

function contentText(content: z.infer<typeof contentSchema> | null | undefined): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content.map((part) => part.text ?? '').join('');
}

/** Tracks tool-call indexes across the chunks of one response (Gemini omits `index`). */
interface ToolState {
  next: number;
  last: number;
}

function* readMessage(part: z.infer<typeof messagePart>, state: ToolState): Generator<ChatChunk> {
  const thinking = part.reasoning ?? part.reasoning_content;
  if (thinking) yield { type: 'reasoning', delta: thinking };
  const text = contentText(part.content);
  if (text) yield { type: 'text', delta: text };
  for (const call of part.tool_calls ?? []) {
    let index = call.index;
    if (index === undefined) {
      if (call.id) {
        index = state.next;
      } else {
        index = Math.max(state.last, 0);
      }
    }
    state.last = index;
    state.next = Math.max(state.next, index + 1);
    const args = call.function?.arguments;
    yield {
      type: 'tool_call',
      index,
      ...(call.id ? { id: call.id } : {}),
      ...(call.function?.name ? { name: call.function.name } : {}),
      ...(args !== undefined && args !== null
        ? { argumentsDelta: typeof args === 'string' ? args : JSON.stringify(args) }
        : {}),
    };
  }
}

/** Converts one decoded response object (a stream chunk or a full completion) to chunks. */
function* readCompletion(
  json: unknown,
  state: ToolState,
  status: number,
  now: Date,
): Generator<ChatChunk> {
  const parsed = completionChunk.safeParse(json);
  if (!parsed.success) return;
  if (parsed.data.error !== undefined && parsed.data.error !== null) {
    throw errorInStream(parsed.data.error, status, now);
  }
  for (const choice of parsed.data.choices ?? []) {
    const part = choice.delta ?? choice.message;
    if (part) yield* readMessage(part, state);
    if (choice.finish_reason) yield { type: 'finish', reason: choice.finish_reason };
  }
  const usage = parsed.data.usage;
  if (usage && (usage.prompt_tokens !== undefined || usage.completion_tokens !== undefined)) {
    yield {
      type: 'usage',
      tokensIn: usage.prompt_tokens ?? 0,
      tokensOut: usage.completion_tokens ?? 0,
    };
  }
}

/** A provider reported an error inside a 200 response (some do, mid-stream). */
function errorInStream(error: unknown, status: number, now: Date): ProviderError {
  const record = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>;
  const message =
    typeof record.message === 'string'
      ? record.message
      : typeof error === 'string'
        ? error
        : 'The provider reported an error';
  const code = record.code ?? record.status;
  const numeric = typeof code === 'number' ? code : typeof code === 'string' ? Number(code) : NaN;
  if (Number.isInteger(numeric) && numeric >= 400) {
    return mapHttpError(numeric, JSON.stringify({ error: { message } }), null, now);
  }
  if (/rate|quota|resource_exhausted|too many/i.test(`${String(code)} ${message}`)) {
    return mapHttpError(429, JSON.stringify({ error: { message } }), null, now);
  }
  return mapHttpError(
    status >= 400 ? status : 500,
    JSON.stringify({ error: { message } }),
    null,
    now,
  );
}

// ---- Request building -------------------------------------------------------------------------------

function toWireMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: 'assistant',
      content: message.content === '' ? null : message.content,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      })),
    };
  }
  if (message.role === 'tool') {
    return { role: 'tool', tool_call_id: message.toolCallId ?? '', content: message.content };
  }
  return { role: message.role, content: message.content };
}

export function buildBody(
  request: ChatRequest,
  model: string,
  stream: boolean,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages: request.messages.map(toWireMessage),
    stream,
  };
  if (stream) body.stream_options = { include_usage: true };
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
  if (request.tools && request.tools.length > 0) {
    body.tools = request.tools.map((tool) => ({
      type: 'function',
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  }
  if (request.jsonMode) body.response_format = { type: 'json_object' };
  return body;
}

// ---- The adapter ---------------------------------------------------------------------------------------

/** An abort controller that also fires on a timeout, remembering which of the two happened. */
function linkedAbort(external?: AbortSignal) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const onExternal = (): void => {
    controller.abort();
  };
  if (external?.aborted) controller.abort();
  external?.addEventListener('abort', onExternal, { once: true });
  return {
    signal: controller.signal,
    get timedOut(): boolean {
      return timedOut;
    },
    arm(ms: number): void {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, ms);
    },
    disarm(): void {
      clearTimeout(timer);
    },
    abort(): void {
      controller.abort();
    },
    dispose(): void {
      clearTimeout(timer);
      external?.removeEventListener('abort', onExternal);
    },
  };
}

/** Reads a stream to its end, discarding the chunks (the test only cares that it worked). */
async function drain(stream: AsyncIterable<ChatChunk>): Promise<number> {
  let count = 0;
  for await (const chunk of stream) count += chunk.type === 'finish' ? 0 : 1;
  return count;
}

export function createOpenAiCompatibleProvider(deps: OpenAiProviderDeps): ChatProvider {
  const { provider, fetch: doFetch, getKey } = deps;
  const now = deps.now ?? ((): Date => new Date());
  const firstByteMs = deps.firstByteTimeoutMs ?? DEFAULT_FIRST_BYTE_TIMEOUT_MS;
  const idleMs = deps.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;

  async function headers(extra: Record<string, string>): Promise<Record<string, string>> {
    const result: Record<string, string> = { ...provider.extraHeaders, ...extra };
    if (provider.keyRef) {
      const key = await getKey(provider.keyRef);
      if (!key)
        throw new ProviderError('auth', 'No API key is stored for this provider', { status: 401 });
      result.Authorization = `Bearer ${key}`;
    }
    return result;
  }

  function toProviderError(
    error: unknown,
    link: ReturnType<typeof linkedAbort>,
    external?: AbortSignal,
  ): ProviderError {
    if (error instanceof ProviderError) return error;
    if (external?.aborted) return new ProviderError('aborted', 'The request was cancelled');
    if (link.timedOut) return new ProviderError('timeout', 'The provider did not answer in time');
    return new ProviderError('network', describe(error));
  }

  async function readBody(response: Response): Promise<string> {
    try {
      return await response.text();
    } catch {
      return '';
    }
  }

  async function* chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    const wantStream = request.stream !== false;
    const link = linkedAbort(signal);
    try {
      const requestHeaders = await headers({
        'Content-Type': 'application/json',
        Accept: wantStream ? 'text/event-stream' : 'application/json',
      });
      if (link.signal.aborted) throw new ProviderError('aborted', 'The request was cancelled');
      link.arm(firstByteMs);
      let response: Response;
      try {
        response = await doFetch(joinUrl(provider.baseUrl, 'chat/completions'), {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(buildBody(request, provider.model, wantStream)),
          signal: link.signal,
        });
      } catch (error) {
        throw toProviderError(error, link, signal);
      }
      if (!response.ok) {
        link.disarm();
        throw mapHttpError(
          response.status,
          await readBody(response),
          response.headers.get('retry-after'),
          now(),
        );
      }

      const state: ToolState = { next: 0, last: -1 };
      const contentType = response.headers.get('content-type') ?? '';
      if (!wantStream || !response.body || !contentType.includes('text/event-stream')) {
        let json: unknown;
        try {
          json = JSON.parse(await response.text());
        } catch (error) {
          throw toProviderError(error, link, signal);
        } finally {
          link.disarm();
        }
        yield* readCompletion(json, state, response.status, now());
        return;
      }

      // Headers are in, words are not: a thinking model may take a while for the first event, but
      // keep-alive comments alone never count as progress (see `sseData`).
      link.arm(firstByteMs);
      try {
        for await (const data of sseData(response.body, () => {
          link.arm(idleMs);
        })) {
          if (data.trim() === '[DONE]') break;
          let json: unknown;
          try {
            json = JSON.parse(data);
          } catch {
            continue; // a keep-alive or a partial line: skip it
          }
          yield* readCompletion(json, state, response.status, now());
        }
      } catch (error) {
        throw toProviderError(error, link, signal);
      }
    } finally {
      // Also reached when the consumer stops early: cut the connection.
      link.abort();
      link.dispose();
    }
  }

  async function listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const link = linkedAbort(signal);
    link.arm(firstByteMs);
    try {
      let response: Response;
      try {
        response = await doFetch(modelsUrl(provider.baseUrl), {
          method: 'GET',
          headers: await headers({ Accept: 'application/json' }),
          signal: link.signal,
        });
      } catch (error) {
        throw toProviderError(error, link, signal);
      }
      if (!response.ok) {
        throw mapHttpError(
          response.status,
          await readBody(response),
          response.headers.get('retry-after'),
          now(),
        );
      }
      let json: unknown;
      try {
        json = JSON.parse(await response.text());
      } catch {
        throw new ProviderError('bad_request', 'The model list is not valid JSON');
      }
      const list = modelList.safeParse(json);
      if (!list.success) throw new ProviderError('bad_request', 'Unexpected model list format');
      const entries = Array.isArray(list.data)
        ? list.data
        : 'data' in list.data
          ? list.data.data
          : list.data.models;
      const models = new Map<string, ModelInfo>();
      for (const raw of entries) {
        const parsed = modelEntry.safeParse(raw);
        if (!parsed.success) continue;
        const id = (parsed.data.id ?? parsed.data.name ?? '').replace(/^models\//, '');
        if (!id || models.has(id)) continue;
        const context =
          parsed.data.context_length ??
          parsed.data.context_window ??
          parsed.data.max_context_length ??
          parsed.data.inputTokenLimit ??
          parsed.data.limits?.max_input_tokens;
        models.set(id, { id, ...(context ? { contextTokens: context } : {}) });
      }
      return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
    } finally {
      link.dispose();
    }
  }

  async function test(signal?: AbortSignal): Promise<TestResult> {
    const started = performance.now();
    const probe: ChatRequest = {
      messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
      maxTokens: 16,
      temperature: 0,
      stream: false,
    };
    try {
      await drain(chat(probe, signal));
    } catch (error) {
      const failure =
        error instanceof ProviderError ? error : new ProviderError('network', describe(error));
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        supportsTools: null,
        error: { code: failure.code, message: failure.message, status: failure.status },
      };
    }
    const latencyMs = Math.round(performance.now() - started);

    // Tools probe: a 400 means the model does not take tool definitions.
    let supportsTools: boolean | null = null;
    try {
      await drain(
        chat(
          {
            ...probe,
            tools: [
              {
                name: 'ping',
                description: 'Returns pong',
                parameters: { type: 'object', properties: {}, additionalProperties: false },
              },
            ],
          },
          signal,
        ),
      );
      supportsTools = true;
    } catch (error) {
      if (error instanceof ProviderError && error.code === 'bad_request') supportsTools = false;
    }
    return { ok: true, latencyMs, supportsTools };
  }

  return { chat, listModels, test };
}
