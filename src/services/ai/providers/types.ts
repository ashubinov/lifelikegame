import type { ChatChunk, ChatRequest, ModelInfo, TestResult } from '@/domain/ai/chat';
import type { AiProvider } from '@/domain/ai/types';

/** A provider the router can call (docs/ai/providers.md "Interface"). */
export interface ChatProvider {
  chat(request: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatChunk>;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
  test(signal?: AbortSignal): Promise<TestResult>;
}

/** Builds the adapter for a stored provider. Tests inject fakes here. */
export type ProviderFactory = (provider: AiProvider) => ChatProvider;

/** The `fetch` the adapters use: the Tauri HTTP plugin in the app, a fake in tests. */
export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Reads the API key of a provider (`secrets_get`); `null` when none is stored. */
export type KeyReader = (keyRef: string) => Promise<string | null>;
