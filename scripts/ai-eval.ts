/**
 * `pnpm ai:eval` — runs the five goal-interview scenarios (tests/ai/fixtures/scenarios.json)
 * against the providers you list and prints a pass/fail table per provider (docs/ai/prompts.md).
 * Use it by hand when you change a prompt.
 *
 *   pnpm ai:eval --mock                      → the scripted stand-in (no network, no keys)
 *   pnpm ai:eval                             → providers from ai-eval.providers.json
 *   pnpm ai:eval --scenario rust-job --config my-providers.json
 *   pnpm ai:eval --list
 *
 * The providers file is a JSON array, e.g.
 *   [{ "name": "groq", "preset": "groq", "model": "llama-3.3-70b-versatile", "apiKeyEnv": "GROQ_API_KEY" },
 *    { "name": "ollama", "baseUrl": "http://localhost:11434/v1", "model": "qwen2.5:14b" }]
 * Keys are read from the environment variables it names, never from the file, and never printed.
 * The file is git-ignored.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { AiProvider } from '../src/domain/ai/types';
import { createOpenAiCompatibleProvider } from '../src/services/ai/providers/openaiCompatible';
import type { ChatProvider } from '../src/services/ai/providers/types';
import { findPreset } from '../src/services/ai/presets';
import { createRouter } from '../src/services/ai/router';
import { formatTable, runScenario, type Scenario, type ScenarioOutcome } from './lib/aiEval';
import { createMockProvider } from './lib/aiEvalMock';

const providerEntry = z.object({
  name: z.string().min(1),
  preset: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().min(1),
  apiKeyEnv: z.string().optional(),
  supportsTools: z.boolean().optional(),
});
const providersFile = z.array(providerEntry).min(1);

const scenarioList = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    language: z.enum(['ru', 'en']),
    capacityMinutes: z.number(),
    opening: z.string(),
    answers: z.array(z.string()),
  }),
);

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

function storedProvider(entry: z.infer<typeof providerEntry>): AiProvider {
  const preset = entry.preset ? findPreset(entry.preset) : undefined;
  const baseUrl = entry.baseUrl ?? preset?.baseUrl;
  if (!baseUrl) throw new Error(`Provider "${entry.name}" needs a baseUrl or a known preset`);
  const now = new Date().toISOString();
  return {
    id: entry.name,
    name: entry.name,
    kind: 'openai_compatible',
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model: entry.model,
    enabled: true,
    priority: 1,
    supportsTools: entry.supportsTools ?? true,
    supportsJson: true,
    contextTokens: null,
    rpmLimit: null,
    rpdLimit: null,
    tpmLimit: null,
    extraHeaders: preset?.extraHeaders ?? {},
    keyRef: entry.apiKeyEnv ? entry.name : null,
    cooldownUntil: null,
    createdAt: now,
    updatedAt: now,
  };
}

function routerFor(provider: AiProvider, adapter: ChatProvider) {
  return createRouter({
    listProviders: () => Promise.resolve([provider]),
    usageCounters: () => Promise.resolve(new Map()),
    recordUsage: () => Promise.resolve(),
    setCooldown: () => Promise.resolve(),
    createProvider: () => adapter,
    now: () => new Date(),
    logicalDate: (now) => now.toISOString().slice(0, 10),
    fallbackEnabled: () => false,
  });
}

async function main(): Promise<void> {
  const file = resolve(process.cwd(), 'tests/ai/fixtures/scenarios.json');
  const scenarios: Scenario[] = scenarioList.parse(JSON.parse(readFileSync(file, 'utf8')));

  if (flag('list')) {
    for (const scenario of scenarios) console.log(`${scenario.id.padEnd(16)} ${scenario.title}`);
    return;
  }
  const wanted = arg('scenario');
  const selected = wanted ? scenarios.filter((scenario) => scenario.id === wanted) : scenarios;
  if (selected.length === 0) throw new Error(`No scenario "${wanted ?? ''}". Try --list.`);

  const targets: { label: string; provider: AiProvider; adapter: ChatProvider }[] = [];
  if (flag('mock')) {
    const provider = storedProvider({
      name: 'mock',
      model: 'mock',
      baseUrl: 'https://mock.invalid/v1',
    });
    targets.push({ label: 'mock', provider, adapter: createMockProvider() });
  } else {
    const configPath = resolve(process.cwd(), arg('config') ?? 'ai-eval.providers.json');
    if (!existsSync(configPath)) {
      throw new Error(
        `${configPath} not found. Create it (see the header of scripts/ai-eval.ts) or use --mock.`,
      );
    }
    for (const entry of providersFile.parse(JSON.parse(readFileSync(configPath, 'utf8')))) {
      const key = entry.apiKeyEnv ? process.env[entry.apiKeyEnv] : undefined;
      if (entry.apiKeyEnv && !key) {
        console.warn(
          `Skipping "${entry.name}": the environment variable ${entry.apiKeyEnv} is not set.`,
        );
        continue;
      }
      const provider = storedProvider(entry);
      targets.push({
        label: `${entry.name}/${entry.model}`,
        provider,
        adapter: createOpenAiCompatibleProvider({
          provider,
          fetch: (url, init) => fetch(url, init),
          getKey: () => Promise.resolve(key ?? null),
        }),
      });
    }
    if (targets.length === 0) throw new Error('No provider to run.');
  }

  const rows: { provider: string; outcome: ScenarioOutcome }[] = [];
  for (const target of targets) {
    for (const scenario of selected) {
      process.stdout.write(`${target.label} · ${scenario.id} … `);
      const started = performance.now();
      const outcome = await runScenario({
        router: routerFor(target.provider, target.adapter),
        scenario,
      });
      const ok = !outcome.error && outcome.checks.every((check) => check.ok);
      console.log(
        `${ok ? 'pass' : 'FAIL'} (${((performance.now() - started) / 1000).toFixed(1)} s)`,
      );
      if (outcome.error) console.log(`   error: ${outcome.error}`);
      for (const check of outcome.checks.filter((item) => !item.ok)) {
        console.log(`   ✗ ${check.name}${check.detail ? `: ${check.detail}` : ''}`);
      }
      rows.push({ provider: target.label, outcome });
    }
  }
  console.log(`\n${formatTable(rows)}`);
  if (
    rows.some(
      ({ outcome }) => outcome.error !== undefined || outcome.checks.some((check) => !check.ok),
    )
  ) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
