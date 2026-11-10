/**
 * Provider-neutral chat types (docs/ai/providers.md). Messages use the OpenAI shape, so any
 * provider can continue a conversation that another one started (the whole history, tool results
 * included, is re-sent).
 */

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

/** One tool call the model made. `arguments` is the raw JSON text the model produced. */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /** Assistant messages that called tools. */
  toolCalls?: ToolCall[] | undefined;
  /** Tool messages: which call this answers. */
  toolCallId?: string | undefined;
}

/** A tool as the model sees it. `parameters` is a JSON Schema object. */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDefinition[] | undefined;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  /** Ask for a single JSON object (`response_format: json_object`). */
  jsonMode?: boolean | undefined;
  /** `false` asks for the whole answer in one response (the `ai.stream` setting). Default: stream. */
  stream?: boolean | undefined;
}

/** What a streaming provider yields. Tool-call chunks are fragments, joined by `collectChat`. */
export type ChatChunk =
  | { type: 'text'; delta: string }
  /** Hidden "thinking" of a reasoning model: shown only as progress, never stored or sent back. */
  | { type: 'reasoning'; delta: string }
  | { type: 'tool_call'; index: number; id?: string; name?: string; argumentsDelta?: string }
  | { type: 'usage'; tokensIn: number; tokensOut: number }
  | { type: 'finish'; reason: string };

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
  tokensIn: number | null;
  tokensOut: number | null;
  finishReason: string | null;
}

export interface ModelInfo {
  id: string;
  /** Context window in tokens, when the provider reports it. */
  contextTokens?: number | undefined;
}

export interface TestResult {
  ok: boolean;
  latencyMs: number;
  /** `false` after the tools probe got a 400, `null` when the probe did not run or was inconclusive. */
  supportsTools: boolean | null;
  error?: { code: ProviderErrorCode; message: string; status?: number | undefined } | undefined;
}

/** One line for the user: `auth · HTTP 401 · the provider's own words`. Never empty. */
export function describeTestError(error: NonNullable<TestResult['error']>): string {
  const parts: string[] = [error.code];
  if (error.status !== undefined) parts.push(`HTTP ${String(error.status)}`);
  const message = error.message.trim();
  if (message !== '') parts.push(message);
  return parts.join(' · ');
}

// ---- Errors --------------------------------------------------------------------------------

export const PROVIDER_ERROR_CODES = [
  'rate_limited',
  'auth',
  'bad_request',
  'context_length',
  'server',
  'timeout',
  'network',
  'content_filtered',
  'aborted',
] as const;
export type ProviderErrorCode = (typeof PROVIDER_ERROR_CODES)[number];

/** Errors after which the same request may work on the same provider a moment later. */
export const TRANSIENT_ERRORS: readonly ProviderErrorCode[] = ['server', 'timeout', 'network'];

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
    readonly details: {
      status?: number | undefined;
      /** How long the provider asked us to wait (`Retry-After`, or a hint in the body). */
      retryAfterMs?: number | undefined;
      /** The limit that was hit looks like a per-day quota, not a per-minute one. */
      dailyLimit?: boolean | undefined;
    } = {},
  ) {
    super(message);
    this.name = 'ProviderError';
  }

  get status(): number | undefined {
    return this.details.status;
  }
  get retryAfterMs(): number | undefined {
    return this.details.retryAfterMs;
  }
  get dailyLimit(): boolean {
    return this.details.dailyLimit === true;
  }
}

/**
 * The provider answered (HTTP 200) but wrote no words and called no tool. Typical for a reasoning
 * model whose whole output budget went on hidden thinking (`finish_reason: length`).
 */
export class EmptyAnswerError extends Error {
  constructor(
    readonly reason: 'length' | 'empty',
    readonly providerName: string,
    readonly model: string,
    readonly tokensOut: number | null,
  ) {
    super(
      reason === 'length'
        ? 'The model spent its whole output budget before writing an answer'
        : 'The model returned an empty answer',
    );
    this.name = 'EmptyAnswerError';
  }
}

/** Why no provider answered: the reason per provider and when the earliest cooldown ends. */
export interface ProviderFailure {
  providerId: string;
  providerName: string;
  code: ProviderErrorCode | 'cooldown' | 'quota' | 'capability';
  message: string;
  /** ISO time the provider becomes usable again, when known. */
  retryAt?: string | undefined;
}

export class AllProvidersFailedError extends Error {
  constructor(
    readonly failures: ProviderFailure[],
    /** ISO time of the earliest cooldown end among the failures. */
    readonly earliestRetryAt: string | null,
    /** Nothing was configured/enabled at all (as opposed to everything failing). */
    readonly noProviders: boolean,
  ) {
    super(noProviders ? 'No AI provider is configured' : 'All AI providers are unavailable');
    this.name = 'AllProvidersFailedError';
  }
}
