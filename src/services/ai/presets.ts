/**
 * The "Add free provider" presets (docs/ai/providers.md). Free-tier limits change often, so the
 * numbers here are only initial guesses for local throttling; the wizard lets the user type the
 * limits they see in their own dashboard.
 */

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  /** Where to get a key (shown as a link; opened in the browser). */
  signupUrl: string | null;
  /** Initial guesses for local throttling; `null` = unknown. */
  limits: { rpm: number | null; rpd: number | null; tpm: number | null };
  extraHeaders: Record<string, string>;
  /** Local servers and some gateways take no key. */
  needsKey: boolean;
  /** The URL contains `{account_id}` that the user fills in. */
  needsAccountId?: boolean;
  /** The user types the URL themselves. */
  custom?: boolean;
  /** Models whose id contains this are listed first (e.g. `:free`). */
  modelHint?: string;
  /** A model to preselect when it exists in the list. */
  suggestedModel?: string;
  /** Position in the recommended chain: Gemini → Groq → Cerebras → Mistral → OpenRouter → GitHub. */
  chainRank: number;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'gemini',
    name: 'Google AI Studio (Gemini)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    signupUrl: 'https://aistudio.google.com/apikey',
    limits: { rpm: 10, rpd: 250, tpm: 250_000 },
    extraHeaders: {},
    needsKey: true,
    suggestedModel: 'gemini-3.8-flash',
    chainRank: 1,
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    signupUrl: 'https://console.groq.com/keys',
    limits: { rpm: 30, rpd: 1000, tpm: null },
    extraHeaders: {},
    needsKey: true,
    suggestedModel: 'llama-3.3-70b-versatile',
    chainRank: 2,
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    signupUrl: 'https://cloud.cerebras.ai',
    limits: { rpm: 30, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: true,
    chainRank: 3,
  },
  {
    id: 'mistral',
    name: 'Mistral (La Plateforme)',
    baseUrl: 'https://api.mistral.ai/v1',
    signupUrl: 'https://console.mistral.ai/api-keys',
    limits: { rpm: 60, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: true,
    suggestedModel: 'mistral-small-latest',
    chainRank: 4,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    signupUrl: 'https://openrouter.ai/keys',
    limits: { rpm: 20, rpd: 50, tpm: null },
    extraHeaders: { 'HTTP-Referer': 'https://lifelikegame.app', 'X-Title': 'LifeLikeGame' },
    needsKey: true,
    modelHint: ':free',
    chainRank: 5,
  },
  {
    id: 'github',
    name: 'GitHub Models',
    baseUrl: 'https://models.github.ai/inference',
    signupUrl: 'https://github.com/marketplace/models',
    limits: { rpm: 10, rpd: 50, tpm: null },
    extraHeaders: {},
    needsKey: true,
    suggestedModel: 'openai/gpt-4.1-mini',
    chainRank: 6,
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    signupUrl: 'https://build.nvidia.com',
    limits: { rpm: 40, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: true,
    chainRank: 7,
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1',
    signupUrl: 'https://dash.cloudflare.com',
    limits: { rpm: null, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: true,
    needsAccountId: true,
    chainRank: 8,
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    baseUrl: 'http://localhost:11434/v1',
    signupUrl: null,
    limits: { rpm: null, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: false,
    chainRank: 9,
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (local)',
    baseUrl: 'http://localhost:1234/v1',
    signupUrl: null,
    limits: { rpm: null, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: false,
    chainRank: 10,
  },
  {
    id: 'custom',
    name: 'Custom (OpenAI-compatible)',
    baseUrl: '',
    signupUrl: null,
    limits: { rpm: null, rpd: null, tpm: null },
    extraHeaders: {},
    needsKey: true,
    custom: true,
    chainRank: 20,
  },
];

export function findPreset(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

/** The preset's URL with the account id filled in. */
export function presetUrl(preset: ProviderPreset, accountId: string): string {
  return preset.baseUrl.replace('{account_id}', accountId.trim());
}

/** Orders models for the picker: the preset's suggestion first, then its hint, then A–Z. */
export function sortModels<T extends { id: string }>(
  models: readonly T[],
  preset?: ProviderPreset,
): T[] {
  const score = (model: T): number => {
    if (preset?.suggestedModel && model.id === preset.suggestedModel) return 0;
    if (preset?.modelHint && model.id.includes(preset.modelHint)) return 1;
    return 2;
  };
  return [...models].sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id));
}
