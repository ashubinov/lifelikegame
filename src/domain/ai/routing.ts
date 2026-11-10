/**
 * Pure decisions of the fallback router (docs/ai/providers.md "Router"): which providers to try, in
 * which order, and how long a provider rests after an error. The async orchestration (calling the
 * providers, counting usage) lives in `services/ai/router.ts`.
 */
import type { ProviderError, ProviderFailure } from './chat';

export interface RouterProvider {
  id: string;
  name: string;
  enabled: boolean;
  /** Lower = tried first. */
  priority: number;
  supportsTools: boolean;
  supportsJson: boolean;
  contextTokens: number | null;
  rpmLimit: number | null;
  rpdLimit: number | null;
  tpmLimit: number | null;
  /** ISO time before which the provider is skipped. */
  cooldownUntil: string | null;
}

/** What the local accounting knows about a provider right now. */
export interface UsageCounters {
  requestsLastMinute: number;
  requestsToday: number;
  tokensLastMinute: number;
}

export interface RequestNeeds {
  tools: boolean;
  json: boolean;
  /** Estimated prompt size. */
  promptTokens: number;
}

export const DEFAULT_RATE_COOLDOWN_MS = 60_000;
/** A rate-limit answer without any hint rests the provider for a minute; never less than this. */
export const MIN_COOLDOWN_MS = 1_000;
/** A cooldown asked for by the provider is capped, so a bogus header cannot park it for days. */
export const MAX_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface Selection {
  candidates: RouterProvider[];
  skipped: ProviderFailure[];
}

/**
 * Enabled providers in `priority` order that can serve the request and are not resting or out of
 * local quota. Everything left out is reported with the reason, for the "all unavailable" message.
 */
export function selectCandidates(
  providers: readonly RouterProvider[],
  usage: ReadonlyMap<string, UsageCounters>,
  needs: RequestNeeds,
  now: Date,
): Selection {
  const ordered = providers
    .filter((provider) => provider.enabled)
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  const candidates: RouterProvider[] = [];
  const skipped: ProviderFailure[] = [];
  const skip = (
    provider: RouterProvider,
    code: ProviderFailure['code'],
    message: string,
    retryAt?: string,
  ): void => {
    skipped.push({ providerId: provider.id, providerName: provider.name, code, message, retryAt });
  };

  for (const provider of ordered) {
    if (needs.tools && !provider.supportsTools) {
      skip(provider, 'capability', 'does not support tools');
      continue;
    }
    if (needs.json && !provider.supportsJson) {
      skip(provider, 'capability', 'does not support JSON mode');
      continue;
    }
    if (provider.contextTokens !== null && needs.promptTokens > provider.contextTokens) {
      skip(provider, 'capability', 'the context is too large for this model');
      continue;
    }
    if (provider.cooldownUntil !== null && new Date(provider.cooldownUntil) > now) {
      skip(provider, 'cooldown', 'resting after a rate limit', provider.cooldownUntil);
      continue;
    }
    const counters = usage.get(provider.id);
    if (counters) {
      if (provider.rpmLimit !== null && counters.requestsLastMinute >= provider.rpmLimit) {
        skip(provider, 'quota', 'per-minute request limit reached', retryAfterMinute(now));
        continue;
      }
      if (provider.rpdLimit !== null && counters.requestsToday >= provider.rpdLimit) {
        skip(provider, 'quota', 'daily request limit reached', nextUtcMidnight(now));
        continue;
      }
      if (
        provider.tpmLimit !== null &&
        counters.tokensLastMinute + needs.promptTokens > provider.tpmLimit
      ) {
        skip(provider, 'quota', 'per-minute token limit reached', retryAfterMinute(now));
        continue;
      }
    }
    candidates.push(provider);
  }
  return { candidates, skipped };
}

/** The start of the next UTC day (the default reset time of daily quotas). */
export function nextUtcMidnight(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  ).toISOString();
}

function retryAfterMinute(now: Date): string {
  return new Date(now.getTime() + DEFAULT_RATE_COOLDOWN_MS).toISOString();
}

/**
 * When a provider that answered `rate_limited` may be tried again: its own `Retry-After` first,
 * the next UTC midnight when the limit looks like a daily quota, a minute otherwise.
 */
export function cooldownUntil(error: ProviderError, now: Date): string {
  if (error.retryAfterMs !== undefined && error.retryAfterMs > 0) {
    const ms = Math.min(Math.max(error.retryAfterMs, MIN_COOLDOWN_MS), MAX_COOLDOWN_MS);
    return new Date(now.getTime() + ms).toISOString();
  }
  if (error.dailyLimit) return nextUtcMidnight(now);
  return retryAfterMinute(now);
}

/** The earliest `retryAt` among failures, or `null` when none has one. */
export function earliestRetry(failures: readonly ProviderFailure[]): string | null {
  let best: string | null = null;
  for (const failure of failures) {
    if (failure.retryAt && (best === null || failure.retryAt < best)) best = failure.retryAt;
  }
  return best;
}

/** `Retry-After` is either seconds or an HTTP date. Returns milliseconds, or `undefined`. */
export function parseRetryAfter(value: string | null | undefined, now: Date): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now.getTime());
}

/**
 * Reads the wait out of a rate-limit message such as "Please try again in 2m30.5s" or
 * "retry after 20 seconds" (Groq, OpenAI, Gemini style). Returns milliseconds, or `undefined`.
 */
export function parseRetryHint(text: string): number | undefined {
  const match =
    /(?:try again|retry)[^0-9]{0,20}(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?![a-z]))?\s*(\d+(?:\.\d+)?)?\s*(ms|s|sec|seconds?)?/i.exec(
      text,
    );
  if (!match) return undefined;
  const [, hours, minutes, amount, unit] = match;
  if (hours === undefined && minutes === undefined && amount === undefined) return undefined;
  let ms = 0;
  if (hours !== undefined) ms += Number(hours) * 3_600_000;
  if (minutes !== undefined) ms += Number(minutes) * 60_000;
  if (amount !== undefined)
    ms += unit?.toLowerCase() === 'ms' ? Number(amount) : Number(amount) * 1000;
  return ms > 0 ? Math.round(ms) : undefined;
}

/** Does the body of a 429 say the daily quota (not the per-minute rate) is spent? */
export function looksLikeDailyLimit(text: string): boolean {
  return /per[\s-]?day|daily|requests per day|\brpd\b|tokens per day|\btpd\b|quota exceeded for the day/i.test(
    text,
  );
}
