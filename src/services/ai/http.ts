import { isTauri } from '@tauri-apps/api/core';
import type { HttpFetch } from './providers/types';

/**
 * The `fetch` for provider requests: the Tauri HTTP plugin in the desktop app (no CORS, the request
 * is made by Rust), the platform `fetch` elsewhere. The plugin is loaded on first use so the main
 * bundle does not carry it for people who never turn the AI on.
 */
export const aiFetch: HttpFetch = async (url, init) => {
  if (isTauri()) {
    const { fetch } = await import('@tauri-apps/plugin-http');
    return fetch(url, init);
  }
  return globalThis.fetch(url, init);
};
