# AI — Providers & Fallback Router

## Goal
Use **free tiers** of several LLM API providers and switch to the next one automatically when one hits its rate limit or fails. Paid keys and local servers must also work. The app never hard-codes a single model: users pick models from each provider's model list.

## Provider abstraction (`src/services/ai/providers/`)
Nearly all providers expose an **OpenAI-compatible** `POST {base_url}/chat/completions` endpoint with `tools`, `stream`, and `response_format`. Implement:
1. `OpenAICompatibleProvider`: the generic adapter. It handles Bearer auth, SSE streaming parse, tool_calls (including streamed partial argument chunks), `response_format: {type:'json_object'}` when supported, and `GET {base_url}/models` for the model picker.
2. `GeminiNativeProvider` (optional, later): only if the OpenAI-compatible Gemini endpoint proves insufficient.

Interface (describe in TS, implement in code):
- `chat(request: ChatRequest, signal): AsyncIterable<ChatChunk>`, where the request includes messages, tools, temperature, maxTokens, and jsonMode.
- `listModels(): Promise<ModelInfo[]>`
- `test(): Promise<TestResult>` (send a tiny prompt and measure latency).
- Errors are mapped to `ProviderError` codes: `rate_limited` (HTTP 429, or a provider-specific quota error; parse the `Retry-After` header or the body hints), `auth` (401/403), `bad_request` (400, e.g. tools unsupported), `context_length`, `server` (5xx), `timeout`, `network`, `content_filtered`.

All HTTP goes through `tauri-plugin-http`'s `fetch` (no CORS issues). Add each provider's host to the http capability scope. API keys are read through the `secrets_get(key_ref)` Rust command right before a request and never cached in global JS state longer than the request.

## Presets (the "Add free provider" wizard)
Seed these presets with name, base URL, signup link, and a suggested model filter. **Free-tier limits change often**, so the wizard shows the signup link, a note that limits vary, and lets the user type the limits they see in their dashboard. The defaults below are only initial guesses for local throttling.

| preset | base URL | get a key at | notes |
|---|---|---|---|
| Google AI Studio (Gemini) | `https://generativelanguage.googleapis.com/v1beta/openai/` | aistudio.google.com → Get API key | Strong models (Flash family) with a big context. The free tier may use data for training. Limits are shown in AI Studio. Good **primary** choice. |
| Groq | `https://api.groq.com/openai/v1` | console.groq.com | Very fast. Open models (Llama, gpt-oss, Qwen, …). Per-model limits around ~30 RPM / ~1000 RPD for many models. Great for chat/streaming. |
| OpenRouter | `https://openrouter.ai/api/v1` | openrouter.ai/keys | Many `:free` models (filter by `:free` suffix). About 20 RPM and 50 requests/day on free models (1000/day after a one-time $10 credit top-up). Needs headers `HTTP-Referer` and `X-Title: LifeLikeGame` (optional but recommended). |
| Cerebras | `https://api.cerebras.ai/v1` | cloud.cerebras.ai | Extremely fast inference of open models. Free-tier availability and limits vary. |
| Mistral (La Plateforme) | `https://api.mistral.ai/v1` | console.mistral.ai | Free "Experiment" plan with account-specific limits (may require agreeing to data use for training). Good multilingual quality, including Russian. |
| GitHub Models | `https://models.github.ai/inference` | github.com/marketplace/models (a GitHub token with `models:read`) | Free with a GitHub account. Low daily limits, but access to strong models. |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` | build.nvidia.com | Free developer access/credits to many open models. |
| Cloudflare Workers AI | `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1` | dash.cloudflare.com | About 10,000 "neurons"/day free. Needs an account id in the URL. |
| Custom (OpenAI-compatible) | user-entered | — | Any paid OpenAI-compatible API (OpenAI, Anthropic-compatible gateways, DeepSeek, etc.) or a local server (Ollama `http://localhost:11434/v1`, LM Studio `http://localhost:1234/v1`). |

Recommended default chain for the user (editable): **Gemini → Groq → Cerebras → Mistral → OpenRouter (free) → GitHub Models**.

Model capability flags per provider entry: `supports_tools`, `supports_json`, and `context_tokens`. "Test connection" probes tools support by sending a trivial tool definition. If the probe gets a 400, it sets `supports_tools=false`.

## Router (`src/services/ai/router.ts`)
For each request:
1. Build the candidate list: enabled providers sorted by `priority`. Filter by the capabilities the request needs (tools, or json, and a context ≥ the estimated prompt tokens).
2. Skip providers in cooldown (`cooldown_until > now`) and providers whose **local counters** say the RPM/RPD/TPM limits are exhausted. Counters come from `ai_usage` in the last 60 s and the current day (UTC or provider-specific reset; default UTC midnight).
3. Try the first candidate:
   - On success, record usage and return.
   - On `rate_limited`, set the cooldown (`Retry-After`, or 60 s for RPM, or until the next reset for daily quotas when the body indicates a daily limit), then **fall through to the next provider**. If streaming had already started, abort, show a small "переключаюсь на {provider}" note, and restart the generation with the next provider.
   - On `server`/`timeout`/`network`, retry once on the same provider with exponential backoff (1 s), then fall through.
   - On `auth`/`bad_request`/`context_length`, don't retry the same provider. Fall through, and surface a warning badge on that provider in settings.
4. If all candidates fail, return a typed error. The UI shows "Все провайдеры недоступны" with the reasons per provider and the time until the earliest cooldown ends.

A **tool-loop safety**: when a conversation switches provider mid-way, the full message history (including tool results) is re-sent in the OpenAI format, so any provider can continue.

**No-tools fallback:** if no available provider supports tools, the agent switches to **JSON mode**. The system prompt asks for a single JSON object `{ "reply": string, "proposal": ProposalOperation[] | null }` validated by zod. On invalid JSON, it retries once with a "fix your JSON" message, then falls back to a plain text reply.

## Token estimation
Use a cheap estimator (chars / 3.5 for mixed RU/EN text) to stay within `context_tokens`. If the context is too large, trim it in this order: old chat messages (summarize them with a short model call), note excerpts, then detailed task lists, which are replaced by aggregates.

## Usage panel
In Settings → AI: per provider, today's requests / RPD limit, tokens in/out, last error, cooldown timer, and average latency. A "Reset counters" button.

## Acceptance criteria
- [ ] Adding a provider from a preset, testing it, listing models, and choosing a model all work.
- [ ] Unit tests for the router with mocked providers: 429 → fallback, Retry-After respected, daily quota cooldown, all-fail error, capability filtering.
- [ ] Streaming chat works with Gemini, Groq, OpenRouter, and a local Ollama, verified manually.
- [ ] Keys are stored only in Windows Credential Manager. Deleting a provider deletes its key.
