/**
 * Managing providers (docs/ai/providers.md): add one from a preset, keep its key in the credential
 * manager, test it, list its models, reorder, enable, delete. Deleting a provider deletes its key.
 */
import type { Repositories } from '@/db/instance';
import type { ModelInfo, TestResult } from '@/domain/ai/chat';
import { checkBaseUrl } from '@/domain/ai/url';
import type { AiProvider, ProviderUsageSummary } from '@/domain/ai/types';
import type { Clock } from '@/domain/time';
import { newId } from '@/lib/id';
import { logger } from '@/services/logger';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { ChatProvider, KeyReader } from './providers/types';
import { findPreset } from './presets';
import { providerKeyRef, type SecretsApi } from './secrets';

export type ProviderErrorKind = 'empty_name' | 'bad_url' | 'insecure_url' | 'not_found';

export class ProviderSetupError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderSetupError';
  }
}

/** What the adapter needs to talk to a server (a saved provider, or a draft in the wizard). */
export interface AdapterConfig {
  id: string;
  baseUrl: string;
  model: string;
  extraHeaders: Record<string, string>;
  keyRef: string | null;
}

export type AdapterFactory = (config: AdapterConfig, getKey: KeyReader) => ChatProvider;

export interface ProviderServiceDeps {
  repos: Repositories;
  secrets: SecretsApi;
  clock: Clock;
  bus: EventBus<DomainEventMap>;
  createAdapter: AdapterFactory;
}

export interface AddProviderInput {
  name: string;
  baseUrl: string;
  model?: string;
  /** The preset it came from (for its chain position); `custom` or omitted for the rest. */
  presetId?: string;
  /** Stored in the credential manager, never in the database. */
  apiKey?: string;
  extraHeaders?: Record<string, string>;
  limits?: { rpm?: number | null; rpd?: number | null; tpm?: number | null };
  supportsTools?: boolean;
  supportsJson?: boolean;
  contextTokens?: number | null;
}

export interface ProviderView extends AiProvider {
  /** A key is stored in the credential manager. */
  hasKey: boolean;
}

export interface ProviderPatch {
  name?: string;
  baseUrl?: string;
  model?: string;
  enabled?: boolean;
  supportsTools?: boolean;
  supportsJson?: boolean;
  contextTokens?: number | null;
  rpmLimit?: number | null;
  rpdLimit?: number | null;
  tpmLimit?: number | null;
  extraHeaders?: Record<string, string>;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function normalisedUrl(input: string): string {
  const checked = checkBaseUrl(input);
  if (checked.ok) return checked.url;
  throw new ProviderSetupError(
    checked.reason === 'insecure' ? 'insecure_url' : 'bad_url',
    `Invalid provider URL: ${checked.reason}`,
  );
}

export function createProviderService(deps: ProviderServiceDeps) {
  const { repos, secrets, clock, bus } = deps;
  const changed = (): void => {
    bus.emit({ type: 'ai.changed' });
  };

  async function require(id: string): Promise<AiProvider> {
    const provider = await repos.ai.getProvider(id);
    if (!provider) throw new ProviderSetupError('not_found', `Provider ${id} not found`);
    return provider;
  }

  async function list(): Promise<ProviderView[]> {
    const providers = await repos.ai.listProviders();
    return Promise.all(
      providers.map(async (provider) => ({
        ...provider,
        hasKey: provider.keyRef ? await secrets.has(provider.keyRef).catch(() => false) : false,
      })),
    );
  }

  async function add(input: AddProviderInput): Promise<AiProvider> {
    const name = input.name.trim();
    if (name === '') throw new ProviderSetupError('empty_name', 'The provider needs a name');
    const baseUrl = normalisedUrl(input.baseUrl);
    const preset = input.presetId ? findPreset(input.presetId) : undefined;
    const id = newId(clock.now());
    const key = input.apiKey?.trim() ?? '';
    const keyRef = key === '' ? null : providerKeyRef(id);

    if (keyRef) await secrets.set(keyRef, key);
    try {
      const top = await repos.ai.maxProviderPriority();
      await repos.ai.insertProvider(
        {
          name,
          baseUrl,
          model: input.model ?? '',
          priority: preset ? preset.chainRank * 10 : (top ?? 0) + 10,
          supportsTools: input.supportsTools ?? true,
          supportsJson: input.supportsJson ?? true,
          contextTokens: input.contextTokens ?? null,
          rpmLimit: input.limits?.rpm ?? preset?.limits.rpm ?? null,
          rpdLimit: input.limits?.rpd ?? preset?.limits.rpd ?? null,
          tpmLimit: input.limits?.tpm ?? preset?.limits.tpm ?? null,
          extraHeaders: input.extraHeaders ?? preset?.extraHeaders ?? {},
          keyRef,
        },
        id,
      );
    } catch (error) {
      // No orphan key if the provider could not be saved.
      if (keyRef) await secrets.delete(keyRef).catch(() => undefined);
      throw error;
    }
    changed();
    return require(id);
  }

  async function update(id: string, patch: ProviderPatch): Promise<AiProvider> {
    await require(id);
    await repos.ai.updateProvider(id, {
      ...patch,
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.baseUrl !== undefined ? { baseUrl: normalisedUrl(patch.baseUrl) } : {}),
    });
    changed();
    return require(id);
  }

  /** Stores a new key (or removes it with `null`). */
  async function setKey(id: string, key: string | null): Promise<void> {
    const provider = await require(id);
    const trimmed = key?.trim() ?? '';
    if (trimmed === '') {
      if (provider.keyRef) await secrets.delete(provider.keyRef);
      await repos.ai.updateProvider(id, { keyRef: null });
    } else {
      const keyRef = provider.keyRef ?? providerKeyRef(id);
      await secrets.set(keyRef, trimmed);
      if (provider.keyRef !== keyRef) await repos.ai.updateProvider(id, { keyRef });
      await repos.ai.setCooldown(id, null);
    }
    changed();
  }

  /** Deletes the provider, its usage rows and its key. */
  async function remove(id: string): Promise<void> {
    const provider = await require(id);
    if (provider.keyRef) await secrets.delete(provider.keyRef);
    await repos.ai.deleteProvider(id);
    changed();
  }

  async function reorder(ids: readonly string[]): Promise<void> {
    await repos.ai.setProviderOrder(ids);
    changed();
  }

  /** Sends a tiny prompt and probes tool support; a working provider also leaves its cooldown. */
  async function test(id: string, signal?: AbortSignal): Promise<TestResult> {
    const provider = await require(id);
    const adapter = deps.createAdapter(provider, (ref) => secrets.get(ref));
    const result = await adapter.test(signal);
    if (!result.ok) {
      // Host, code and the provider's own message — never the key or the prompt.
      logger.warn('ai provider test failed', {
        provider: provider.name,
        host: hostOf(provider.baseUrl),
        model: provider.model,
        code: result.error?.code,
        status: result.error?.status,
        message: result.error?.message.slice(0, 300),
      });
    }
    if (result.ok) {
      if (result.supportsTools !== null && result.supportsTools !== provider.supportsTools) {
        await repos.ai.updateProvider(id, { supportsTools: result.supportsTools });
      }
      await repos.ai.setCooldown(id, null);
    }
    changed();
    return result;
  }

  async function listModels(id: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const provider = await require(id);
    return deps.createAdapter(provider, (ref) => secrets.get(ref)).listModels(signal);
  }

  /**
   * Talks to a server that is not saved yet (the wizard): lists its models with the key the user
   * typed. The key is only held for this call.
   */
  async function probe(
    draft: { baseUrl: string; apiKey?: string; extraHeaders?: Record<string, string> },
    signal?: AbortSignal,
  ): Promise<ModelInfo[]> {
    const baseUrl = normalisedUrl(draft.baseUrl);
    const key = draft.apiKey?.trim() ?? '';
    const adapter = deps.createAdapter(
      {
        id: 'draft',
        baseUrl,
        model: '',
        extraHeaders: draft.extraHeaders ?? {},
        keyRef: key === '' ? null : 'draft',
      },
      () => Promise.resolve(key),
    );
    return adapter.listModels(signal);
  }

  async function usage(): Promise<Map<string, ProviderUsageSummary>> {
    return repos.ai.usageSummary(clock.now());
  }

  async function resetCounters(providerId?: string): Promise<void> {
    await repos.ai.resetUsage(clock.now(), providerId);
    changed();
  }

  return {
    list,
    add,
    update,
    setKey,
    remove,
    reorder,
    test,
    listModels,
    probe,
    usage,
    resetCounters,
  };
}

export type ProviderService = ReturnType<typeof createProviderService>;
