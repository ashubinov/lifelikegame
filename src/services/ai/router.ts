/**
 * The fallback router (docs/ai/providers.md "Router"): picks the providers that can serve a
 * request, calls them in priority order and moves on when one is rate-limited or broken.
 *
 * Everything it touches is injected, so the tests drive it with mocked providers and a fake clock.
 */
import {
  AllProvidersFailedError,
  ProviderError,
  TRANSIENT_ERRORS,
  type ChatChunk,
  type ChatRequest,
  type ProviderFailure,
} from '@/domain/ai/chat';
import {
  cooldownUntil,
  earliestRetry,
  selectCandidates,
  type RequestNeeds,
  type RouterProvider,
  type Selection,
  type UsageCounters,
} from '@/domain/ai/routing';
import { estimateTokens } from '@/domain/ai/text';
import type { AiProvider } from '@/domain/ai/types';
import type { InsertUsage } from '@/db/repositories/aiRepo';
import type { LogicalDate } from '@/domain/time';
import type { ProviderFactory } from './providers/types';

/** What the router yields: the provider's chunks plus notes about which provider is working. */
export type RouterEvent =
  | ChatChunk
  /** A provider starts (or restarts) the answer: discard everything received so far. */
  | { type: 'attempt'; provider: AiProvider }
  /** The router gave up on a provider and moves to the next one. */
  | {
      type: 'switch';
      from: AiProvider;
      to: AiProvider;
      reason: ProviderFailure['code'];
      message: string;
    };

export interface RouterDeps {
  listProviders: () => Promise<AiProvider[]>;
  usageCounters: (now: Date) => Promise<Map<string, UsageCounters>>;
  recordUsage: (input: InsertUsage) => Promise<void>;
  setCooldown: (providerId: string, until: string | null) => Promise<void>;
  createProvider: ProviderFactory;
  now: () => Date;
  logicalDate: (now: Date) => LogicalDate;
  /** Waits; rejects with an `aborted` error when `signal` fires. Real timers by default. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** `ai.fallback_enabled`: when off, only the first candidate is tried. */
  fallbackEnabled: () => boolean;
  /** Delay before the single same-provider retry of a transient error. */
  retryBackoffMs?: number;
}

export interface RouteOptions {
  signal?: AbortSignal | undefined;
  /** Try this provider first ("use another provider" for one message). */
  preferProviderId?: string | undefined;
}

export const DEFAULT_RETRY_BACKOFF_MS = 1000;

export function toRouterProvider(provider: AiProvider): RouterProvider {
  return {
    id: provider.id,
    name: provider.name,
    enabled: provider.enabled,
    priority: provider.priority,
    supportsTools: provider.supportsTools,
    supportsJson: provider.supportsJson,
    contextTokens: provider.contextTokens,
    rpmLimit: provider.rpmLimit,
    rpdLimit: provider.rpdLimit,
    tpmLimit: provider.tpmLimit,
    cooldownUntil: provider.cooldownUntil,
  };
}

/** What a request needs from a provider. */
export function needsOf(request: ChatRequest): RequestNeeds {
  const prompt =
    request.messages.reduce((sum, message) => sum + estimateTokens(message.content), 0) +
    estimateTokens(JSON.stringify(request.tools ?? []));
  return {
    tools: (request.tools?.length ?? 0) > 0,
    json: request.jsonMode === true,
    promptTokens: prompt,
  };
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ProviderError('aborted', 'The request was cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new ProviderError('aborted', 'The request was cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function asProviderError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  return new ProviderError('network', error instanceof Error ? error.message : 'unknown error');
}

export function createRouter(deps: RouterDeps) {
  const sleep = deps.sleep ?? defaultSleep;
  const backoff = deps.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;

  /** Which providers could serve a request right now, and why the others cannot. */
  async function plan(needs: RequestNeeds): Promise<Selection & { enabledCount: number }> {
    const providers = await deps.listProviders();
    const usage = await deps.usageCounters(deps.now());
    const selection = selectCandidates(providers.map(toRouterProvider), usage, needs, deps.now());
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    return {
      candidates: selection.candidates.flatMap((candidate) => {
        const full = byId.get(candidate.id);
        return full ? [toRouterProvider(full)] : [];
      }),
      skipped: selection.skipped,
      enabledCount: providers.filter((provider) => provider.enabled).length,
    };
  }

  async function* chat(
    request: ChatRequest,
    options: RouteOptions = {},
  ): AsyncGenerator<RouterEvent> {
    const { signal } = options;
    const needs = needsOf(request);
    const providers = await deps.listProviders();
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    const usage = await deps.usageCounters(deps.now());
    const selection = selectCandidates(providers.map(toRouterProvider), usage, needs, deps.now());

    let order = selection.candidates.flatMap((candidate) => {
      const full = byId.get(candidate.id);
      return full ? [full] : [];
    });
    if (options.preferProviderId) {
      const preferred = order.find((provider) => provider.id === options.preferProviderId);
      if (preferred) order = [preferred, ...order.filter((provider) => provider !== preferred)];
    }
    if (!deps.fallbackEnabled()) order = order.slice(0, 1);

    const failures: ProviderFailure[] = [...selection.skipped];
    if (order.length === 0) {
      const anyEnabled = providers.some((provider) => provider.enabled);
      throw new AllProvidersFailedError(failures, earliestRetry(failures), !anyEnabled);
    }

    for (const [position, provider] of order.entries()) {
      const adapter = deps.createProvider(provider);
      let attempt = 0;
      for (;;) {
        if (signal?.aborted) throw new ProviderError('aborted', 'The request was cancelled');
        yield { type: 'attempt', provider };
        const startedAt = deps.now();
        const began = performance.now();
        let tokensIn: number | null = null;
        let tokensOut: number | null = null;
        let produced = 0;
        try {
          for await (const chunk of adapter.chat(request, signal)) {
            if (chunk.type === 'usage') {
              tokensIn = chunk.tokensIn;
              tokensOut = chunk.tokensOut;
            } else if (chunk.type === 'text' || chunk.type === 'reasoning') {
              produced += chunk.delta.length;
            } else if (chunk.type === 'tool_call') {
              produced += (chunk.argumentsDelta?.length ?? 0) + (chunk.name?.length ?? 0);
            }
            yield chunk;
          }
        } catch (raw) {
          const error = asProviderError(raw);
          await record(provider, startedAt, began, null, null, error.code);
          if (error.code === 'aborted' || signal?.aborted) {
            throw new ProviderError('aborted', 'The request was cancelled');
          }
          if (TRANSIENT_ERRORS.includes(error.code) && attempt === 0) {
            attempt += 1;
            await sleep(backoff, signal);
            continue;
          }
          let retryAt: string | undefined;
          if (error.code === 'rate_limited') {
            retryAt = cooldownUntil(error, deps.now());
            await deps.setCooldown(provider.id, retryAt);
          }
          failures.push({
            providerId: provider.id,
            providerName: provider.name,
            code: error.code,
            message: error.message,
            retryAt,
          });
          const next = order[position + 1];
          if (next) {
            yield {
              type: 'switch',
              from: provider,
              to: next,
              reason: error.code,
              message: error.message,
            };
          }
          break;
        }
        // Success: providers that send no usage get an estimate, so the local limits still work.
        await record(
          provider,
          startedAt,
          began,
          tokensIn ?? Math.ceil(needs.promptTokens),
          tokensOut ?? Math.ceil(produced / 3.5),
          'ok',
        );
        return;
      }
    }
    throw new AllProvidersFailedError(failures, earliestRetry(failures), false);
  }

  async function record(
    provider: AiProvider,
    startedAt: Date,
    began: number,
    tokensIn: number | null,
    tokensOut: number | null,
    status: string,
  ): Promise<void> {
    await deps.recordUsage({
      providerId: provider.id,
      model: provider.model,
      startedAt,
      latencyMs: Math.round(performance.now() - began),
      tokensIn,
      tokensOut,
      status,
      logicalDate: deps.logicalDate(startedAt),
    });
  }

  return { chat, plan };
}

export type Router = ReturnType<typeof createRouter>;
