/**
 * API keys live in the OS credential manager (CLAUDE.md rule 8). This is the frontend's view of the
 * four Rust commands; a key is read right before a request and never kept in JS state.
 *
 * Outside the desktop shell (tests, a plain browser preview) an in-memory store stands in. It is
 * never persisted — a preview must not pretend to keep a secret.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export interface SecretsApi {
  set(account: string, value: string): Promise<void>;
  get(account: string): Promise<string | null>;
  has(account: string): Promise<boolean>;
  delete(account: string): Promise<void>;
}

/** The credential-manager account of a provider's key. */
export function providerKeyRef(providerId: string): string {
  return `ai-provider-${providerId}`;
}

export function createTauriSecrets(): SecretsApi {
  return {
    set: async (account, value) => {
      await invoke('secrets_set', { account, value });
    },
    get: (account) => invoke<string | null>('secrets_get', { account }),
    has: (account) => invoke<boolean>('secrets_has', { account }),
    delete: async (account) => {
      await invoke('secrets_delete', { account });
    },
  };
}

export function createMemorySecrets(): SecretsApi & { snapshot(): Record<string, string> } {
  const store = new Map<string, string>();
  return {
    set: (account, value) => {
      store.set(account, value);
      return Promise.resolve();
    },
    get: (account) => Promise.resolve(store.get(account) ?? null),
    has: (account) => Promise.resolve(store.has(account)),
    delete: (account) => {
      store.delete(account);
      return Promise.resolve();
    },
    snapshot: () => Object.fromEntries(store),
  };
}

const native = createTauriSecrets();
const fallback = createMemorySecrets();
const pick = (): SecretsApi => (isTauri() ? native : fallback);

/** The secrets store of the running app. */
export const secrets: SecretsApi = {
  set: (account, value) => pick().set(account, value),
  get: (account) => pick().get(account),
  has: (account) => pick().has(account),
  delete: (account) => pick().delete(account),
};
