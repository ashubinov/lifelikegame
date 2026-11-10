/**
 * The checks and the runner behind `pnpm ai:eval` (docs/ai/prompts.md "Evaluation fixtures").
 *
 * A scenario is run through the real agent (prompt, tools, proposal tools) over an in-memory
 * database; the resulting proposal is then checked independently of the tools' own validation:
 * it parses, the skill graph is acyclic, tasks fit the daily capacity, achievements use a valid
 * DSL, and the reply is in the right language.
 */
import { criteriaSchema } from '../../src/domain/achievements/dsl';
import { operationSchema, type ProposalOperation } from '../../src/domain/ai/operations';
import { wouldCreateCycle } from '../../src/domain/skills/graph';
import { validateOperations } from '../../src/domain/ai/validate';
import { createRepositories } from '../../src/db/instance';
import { defaultSettings } from '../../src/domain/settings/schema';
import { getLogicalDate } from '../../src/domain/time';
import { createAgent, type AgentEvent } from '../../src/services/ai/agent';
import type { Router } from '../../src/services/ai/router';
import { buildWorld } from '../../src/services/ai/world';
import { FakeClock } from '../../tests/utils/FakeClock';
import { createTestDb } from '../../tests/utils/sqlite';

export interface Scenario {
  id: string;
  title: string;
  language: 'ru' | 'en';
  capacityMinutes: number;
  opening: string;
  answers: string[];
}

export interface CheckResult {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface ScenarioOutcome {
  scenario: string;
  checks: CheckResult[];
  turns: number;
  error?: string;
}

const CYRILLIC = /[Ѐ-ӿ]/g;
const LATIN = /[A-Za-z]/g;

/** Is the text mostly in the expected language? (Only Russian vs Latin script is told apart.) */
export function languageMatches(text: string, language: 'ru' | 'en'): boolean {
  const cyrillic = (text.match(CYRILLIC) ?? []).length;
  const latin = (text.match(LATIN) ?? []).length;
  if (cyrillic + latin < 20) return true; // too short to judge
  return language === 'ru' ? cyrillic >= latin : latin > cyrillic;
}

/** Sum of task estimates per scheduled day, and the days that exceed the capacity. */
export function overloadedDays(
  operations: readonly ProposalOperation[],
  capacityMinutes: number,
): { date: string; minutes: number }[] {
  const perDay = new Map<string, number>();
  for (const op of operations) {
    if (op.op !== 'create_task' || !op.scheduledDate) continue;
    perDay.set(op.scheduledDate, (perDay.get(op.scheduledDate) ?? 0) + (op.estimateMinutes ?? 0));
  }
  return [...perDay.entries()]
    .filter(([, minutes]) => minutes > capacityMinutes)
    .map(([date, minutes]) => ({ date, minutes }));
}

/** Checks one finished conversation against the acceptance rules. */
export function checkOutcome(
  scenario: Scenario,
  operations: readonly ProposalOperation[],
  reply: string,
  validationProblems: readonly string[],
): CheckResult[] {
  const checks: CheckResult[] = [];
  const add = (name: string, ok: boolean, detail?: string): void => {
    checks.push({ name, ok, ...(detail ? { detail } : {}) });
  };

  const parsed = operations.every((op) => operationSchema.safeParse(op).success);
  add(
    'proposal parses',
    operations.length > 0 && parsed,
    operations.length === 0 ? 'no proposal' : undefined,
  );

  const edges = operations.flatMap((op) => (op.op === 'create_skill_edge' ? [op] : []));
  const acyclic = edges.every(
    (edge, index) =>
      !wouldCreateCycle(
        edges.slice(0, index).map((e) => ({ fromSkillId: e.fromRef, toSkillId: e.toRef })),
        edge.fromRef,
        edge.toRef,
      ),
  );
  add('skill graph is acyclic', acyclic);

  const overloaded = overloadedDays(operations, scenario.capacityMinutes);
  add(
    'tasks fit the daily capacity',
    overloaded.length === 0,
    overloaded.length > 0
      ? `${overloaded[0]?.date ?? ''}: ${String(overloaded[0]?.minutes ?? 0)} min`
      : undefined,
  );

  const achievements = operations.flatMap((op) => (op.op === 'create_achievement' ? [op] : []));
  const dslOk = achievements.every((op) => criteriaSchema.safeParse(op.criteria).success);
  add('achievements use valid DSL', dslOk);

  add('references and dates are valid', validationProblems.length === 0, validationProblems[0]);
  add('reply language matches', languageMatches(reply, scenario.language));
  return checks;
}

export interface RunOptions {
  router: Router;
  scenario: Scenario;
  /** Fixed "now" so dates in prompts are reproducible. */
  now?: Date;
  maxTurns?: number;
  onEvent?: (event: AgentEvent) => void;
}

/** Runs the goal interview of a scenario: the opening, then the scripted answers while it asks. */
export async function runScenario(options: RunOptions): Promise<ScenarioOutcome> {
  const { scenario, router } = options;
  const clock = new FakeClock(options.now ?? new Date('2026-11-09T09:00:00.000Z'));
  const testDb = createTestDb();
  const repos = createRepositories(testDb.db, clock);
  const settings = {
    ...defaultSettings(),
    'tasks.daily_capacity_minutes': scenario.capacityMinutes,
    'ai.response_language': scenario.language,
    'ai.stream': false,
  };
  const agent = createAgent({ repos, router, clock, getSettings: () => settings, timeZone: 'UTC' });
  const conversation = await repos.ai.insertConversation({ mode: 'goal_interview' });

  const messages = [scenario.opening, ...scenario.answers];
  const maxTurns = options.maxTurns ?? messages.length + 1;
  let reply = '';
  let turns = 0;
  let error: string | undefined;

  try {
    for (let turn = 0; turn < maxTurns; turn += 1) {
      const text = messages[turn] ?? 'Продолжай, пожалуйста: предложи полный план.';
      turns += 1;
      for await (const event of agent.runTurn({ conversationId: conversation.id, text })) {
        options.onEvent?.(event);
        if (event.type === 'error') throw event.error;
        if (event.type === 'message' && event.message.role === 'assistant')
          reply = event.message.content || reply;
      }
      if ((await repos.ai.listProposals(conversation.id)).length > 0) break;
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }

  const proposals = await repos.ai.listProposals(conversation.id);
  const operations = proposals.flatMap((proposal) => proposal.operations);
  const today = getLogicalDate(clock.now(), settings['general.day_start_hour'], 'UTC');
  const world = await buildWorld(repos, today, operations);
  const problems = validateOperations([], operations, world);
  const checks = checkOutcome(scenario, operations, reply, problems);
  testDb.raw.close();
  return { scenario: scenario.id, checks, turns, ...(error ? { error } : {}) };
}

/** A plain-text table: one row per scenario, one column per check. */
export function formatTable(
  rows: readonly { provider: string; outcome: ScenarioOutcome }[],
): string {
  const names = [...new Set(rows.flatMap((row) => row.outcome.checks.map((check) => check.name)))];
  const header = ['provider', 'scenario', 'turns', ...names, 'result'];
  const body = rows.map(({ provider, outcome }) => {
    const byName = new Map(outcome.checks.map((check) => [check.name, check]));
    const cells = names.map((name) => (byName.get(name)?.ok ? 'pass' : 'FAIL'));
    const ok =
      !outcome.error && outcome.checks.length > 0 && outcome.checks.every((check) => check.ok);
    return [provider, outcome.scenario, String(outcome.turns), ...cells, ok ? 'PASS' : 'FAIL'];
  });
  const widths = header.map((title, i) =>
    Math.max(title.length, ...body.map((row) => (row[i] ?? '').length)),
  );
  const line = (cells: readonly string[]): string =>
    cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join('  ');
  return [line(header), line(widths.map((w) => '-'.repeat(w))), ...body.map(line)].join('\n');
}
