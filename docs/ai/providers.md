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

---

## Implementation notes (M8)

**Waiting.** Only SSE events that carry `data:` count as activity; comment lines (OpenRouter's `: OPENROUTER PROCESSING`) do not. The first event may take up to 60 s after the headers, later gaps up to 45 s, then the attempt ends as `timeout` (one retry, then the next provider). `reasoning` / `reasoning_content` deltas are data events: they keep the attempt alive and are shown only as a character counter in the chat.

Code: pure rules in `src/domain/ai/routing.ts` (candidate selection, cooldowns, `Retry-After` parsing); `src/services/ai/providers/openaiCompatible.ts` (adapter), `sse.ts` (event stream parser), `router.ts`, `presets.ts`, `providersService.ts` (add / edit / test / delete), `secrets.ts` and `http.ts` (the Tauri HTTP plugin's `fetch`, loaded on first use); rows in `ai_providers` / `ai_usage` through `aiRepo`.

**Adapter.**
- Streaming asks for `stream_options.include_usage`; with `ai.stream` off it makes a plain request and reads the whole answer. Tool-call fragments are joined by index; Gemini sends calls without `index`, so a new `id` opens a new call.
- Time limits: 60 s to the first byte, 45 s of silence in a stream (`timeout`).
- Errors become `ProviderError`: 429 → `rate_limited` (the wait comes from `Retry-After`, else from a hint in the message such as "try again in 2m30s"; a message that mentions a daily / per-day limit marks it a daily quota); 401 / 402 / 403 → `auth`; 413 or a 400 that talks about context length → `context_length`; a 400 that talks about safety → `content_filtered`; other 400 / 404 / 422 → `bad_request`; 408 / 504 → `timeout`; 5xx → `server`; a failed `fetch` → `network`; the user's stop → `aborted`. An error object inside a 200 stream is mapped the same way.
- `listModels` accepts `{data: […]}`, `{models: […]}` or a bare array, strips Gemini's `models/` prefix and reads the context size when the list carries one. GitHub Models keeps its catalog at `https://models.github.ai/catalog/models`.
- `test()` sends a one-word prompt, measures latency, then repeats it with a trivial tool: a 400 sets `supports_tools = false`.
- The key is read with `secrets_get` inside the request and dropped afterwards. A provider without `key_ref` (a local server) is called without `Authorization`.

**Router.**
- Candidates: enabled providers by `priority`, minus those that lack a needed capability (tools / JSON / context size), rest after a rate limit (`cooldown_until`), or have used their local quota (RPM from the last 60 s, RPD since UTC midnight, TPM from the last minute plus the prompt). Every attempt, failed ones too, writes an `ai_usage` row; a provider that reports no usage gets an estimate so the local limits keep working.
- On `rate_limited` the provider rests (`Retry-After`, a body hint, the next UTC midnight for a daily quota, otherwise 60 s; never more than 24 h) and the next candidate starts the answer again — the router yields an `attempt` event for every start, and a consumer discards what it received. `server` / `timeout` / `network` get one retry on the same provider after 1 s; `auth` / `bad_request` / `context_length` go straight to the next one.
- When everything fails the router throws `AllProvidersFailedError`: the reason per provider (including the skipped ones) and the earliest time any of them is free again. With `ai.fallback_enabled` off only the first candidate is tried. "Answer through another provider" puts the chosen one first for one message.
- The settings show a warning badge on a provider whose newest failure is `auth`, `bad_request` or `context_length` and is newer than its last success.

**Presets.** `presets.ts` carries the table above with initial limit guesses (editable in the wizard) and a `chainRank`: a provider added from a preset gets `priority = 10 × rank`, so the recommended chain Gemini → Groq → Cerebras → Mistral → OpenRouter → GitHub emerges by itself; custom providers go to the end. The HTTP plugin sends the webview's origin (`http://tauri.localhost`); Ollama must be started with `OLLAMA_ORIGINS=http://tauri.localhost`, which the wizard says.

**Keys and URLs.** Only HTTPS URLs are accepted, plus plain HTTP for `localhost` and `127.0.0.1` (the hosts of the HTTP scope in `capabilities/default.json`; an IPv6 literal is not accepted). Deleting a provider deletes its key, its usage rows and its cooldown; a provider that could not be saved leaves no orphan key. Keys never appear in the database, settings, logs or error messages (a test dumps every table to prove it).
