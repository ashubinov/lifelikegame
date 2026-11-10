import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { operationSchema } from '@/domain/ai/operations';
import type { AiProvider } from '@/domain/ai/types';
import { createRouter } from '@/services/ai/router';
import {
  checkOutcome,
  formatTable,
  languageMatches,
  overloadedDays,
  runScenario,
  type Scenario,
} from '../scripts/lib/aiEval';
import { createMockProvider } from '../scripts/lib/aiEvalMock';

const scenarios = JSON.parse(
  readFileSync(resolve(process.cwd(), 'tests/ai/fixtures/scenarios.json'), 'utf8'),
) as Scenario[];

const mockProvider: AiProvider = {
  id: 'mock',
  name: 'mock',
  kind: 'openai_compatible',
  baseUrl: 'https://mock.invalid/v1',
  model: 'mock',
  enabled: true,
  priority: 1,
  supportsTools: true,
  supportsJson: true,
  contextTokens: null,
  rpmLimit: null,
  rpdLimit: null,
  tpmLimit: null,
  extraHeaders: {},
  keyRef: null,
  cooldownUntil: null,
  createdAt: '2026-11-09T00:00:00.000Z',
  updatedAt: '2026-11-09T00:00:00.000Z',
};

const mockRouter = () =>
  createRouter({
    listProviders: () => Promise.resolve([mockProvider]),
    usageCounters: () => Promise.resolve(new Map()),
    recordUsage: () => Promise.resolve(),
    setCooldown: () => Promise.resolve(),
    createProvider: () => createMockProvider(),
    now: () => new Date('2026-11-09T09:00:00.000Z'),
    logicalDate: () => '2026-11-09',
    fallbackEnabled: () => false,
  });

describe('the evaluation scenarios', () => {
  it('has the five scenarios the spec names', () => {
    expect(scenarios.map((s) => s.id)).toEqual([
      'rust-job',
      'half-marathon',
      'japanese-n4',
      'side-project',
      'books-24',
    ]);
  });

  it.each(scenarios.map((s) => [s.id, s] as const))(
    'runs %s end to end with a well-behaved model: questions first, then one valid proposal',
    async (_id, scenario) => {
      const outcome = await runScenario({ router: mockRouter(), scenario });
      expect(outcome.error).toBeUndefined();
      expect(outcome.turns).toBe(2);
      expect(outcome.checks.filter((check) => !check.ok)).toEqual([]);
    },
  );
});

describe('the checks', () => {
  const scenario = scenarios[0]!;
  const task = (date: string, minutes: number) =>
    operationSchema.parse({
      op: 'create_task',
      title: 'T',
      scheduledDate: date,
      estimateMinutes: minutes,
    });

  it('flags a day over the daily capacity', () => {
    expect(
      overloadedDays(
        [task('2026-11-10', 100), task('2026-11-10', 100), task('2026-11-11', 60)],
        180,
      ),
    ).toEqual([{ date: '2026-11-10', minutes: 200 }]);
  });

  it('tells Russian from English replies', () => {
    expect(languageMatches('Я предложил план на ближайшие две недели', 'ru')).toBe(true);
    expect(languageMatches('I proposed a plan for the next two weeks and more', 'ru')).toBe(false);
    expect(languageMatches('I proposed a plan for the next two weeks and more', 'en')).toBe(true);
    expect(languageMatches('ok', 'ru')).toBe(true); // too short to judge
  });

  it('fails an empty proposal, a bad reply language and validation problems', () => {
    const checks = checkOutcome(scenario, [], 'Here is a long English reply without any proposal', [
      'bad ref',
    ]);
    const failed = checks.filter((check) => !check.ok).map((check) => check.name);
    expect(failed).toEqual([
      'proposal parses',
      'references and dates are valid',
      'reply language matches',
    ]);
  });

  it('prints a table with one row per run', () => {
    const table = formatTable([
      { provider: 'p', outcome: { scenario: 's1', turns: 2, checks: [{ name: 'a', ok: true }] } },
      { provider: 'p', outcome: { scenario: 's2', turns: 3, checks: [{ name: 'a', ok: false }] } },
    ]);
    expect(table).toContain('PASS');
    expect(table).toContain('FAIL');
    expect(table.split('\n')).toHaveLength(4);
  });
});
