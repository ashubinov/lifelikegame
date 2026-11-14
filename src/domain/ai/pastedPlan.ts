/**
 * A plan pasted by the user (docs/ai/tools-and-proposals.md "Pasted plans"): the answer of any
 * chatbot site, asked with the instruction the app copies for it. The text is turned into the same
 * proposal operations the built-in agent produces, so it goes through the same review card,
 * validation, atomic apply and undo. Nothing here touches the database.
 */
import {
  describeZodError,
  MAX_OPERATIONS,
  operationSchema,
  type ProposalOperation,
} from './operations';
import { isRecord, restoreTitles } from './wire';

/** Bigger pastes are not a plan (and would freeze the textarea). */
export const MAX_PASTED_PLAN_CHARS = 300_000;
export const MAX_PLAN_TITLE = 120;
export const MAX_PLAN_SUMMARY = 4000;

export type PastedPlanProblem =
  | { code: 'empty' }
  | { code: 'too_long' }
  | { code: 'not_json'; detail: string }
  | { code: 'no_operations' }
  | { code: 'too_many'; count: number }
  /** `index` is 0-based; `detail` is English, meant to be sent back to the chatbot. */
  | { code: 'invalid_operation'; index: number; op: string; detail: string }
  | { code: 'invalid_plan'; detail: string };

export type PastedPlan =
  | { ok: true; title: string; summary: string; operations: ProposalOperation[] }
  | { ok: false; problems: PastedPlanProblem[] };

/**
 * The JSON inside a chatbot answer: a ```json fence when there is one, otherwise everything from
 * the first `{` or `[` to the last `}` or `]` (so a sentence before or after does not matter).
 */
export function extractJsonText(text: string): string | null {
  const fence = /```(?:json|JSON)?\s*\n([\s\S]*?)```/.exec(text);
  const source = fence?.[1] ?? text;
  const start = source.search(/[[{]/);
  if (start < 0) return null;
  const end = Math.max(source.lastIndexOf('}'), source.lastIndexOf(']'));
  if (end <= start) return null;
  return source.slice(start, end + 1);
}

/** Smart quotes and trailing commas are the usual reasons a copied answer is not strict JSON. */
function lenientParse(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch (first) {
    const repaired = json.replace(/[“”]/g, '"').replace(/,(\s*[}\]])/g, '$1');
    if (repaired === json) throw first;
    return JSON.parse(repaired) as unknown;
  }
}

/** One raw operation as a model may write it: `type` for `op`, `titleText` for `title`. */
function normalizeOperation(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const restored = restoreTitles(raw) as Record<string, unknown>;
  if (restored.op === undefined && typeof restored.type === 'string') {
    const { type, ...rest } = restored;
    return { op: type, ...rest };
  }
  return restored;
}

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

/**
 * Parses and shape-checks a pasted plan. Accepted forms: `{title?, summary?, operations: [...]}`
 * (also `proposalTitle` or `ops`), or a bare array of operations. References between operations
 * and to existing data are checked later, against the database (`validateOperationsDetailed`).
 */
export function parsePastedPlan(input: string): PastedPlan {
  const trimmed = input.trim();
  if (trimmed === '') return { ok: false, problems: [{ code: 'empty' }] };
  if (trimmed.length > MAX_PASTED_PLAN_CHARS)
    return { ok: false, problems: [{ code: 'too_long' }] };

  const json = extractJsonText(trimmed);
  if (json === null) {
    return { ok: false, problems: [{ code: 'not_json', detail: 'No JSON object found' }] };
  }
  let data: unknown;
  try {
    data = lenientParse(json);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Invalid JSON';
    return { ok: false, problems: [{ code: 'not_json', detail }] };
  }

  const container = isRecord(data) ? data : {};
  const rawOps: unknown = Array.isArray(data) ? data : (container.operations ?? container.ops);
  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    return { ok: false, problems: [{ code: 'no_operations' }] };
  }
  if (rawOps.length > MAX_OPERATIONS) {
    return { ok: false, problems: [{ code: 'too_many', count: rawOps.length }] };
  }

  const problems: PastedPlanProblem[] = [];
  const operations: ProposalOperation[] = [];
  rawOps.forEach((raw, index) => {
    const normalized = normalizeOperation(raw);
    const parsed = operationSchema.safeParse(normalized);
    if (parsed.success) {
      operations.push(parsed.data);
      return;
    }
    const op = isRecord(normalized) && typeof normalized.op === 'string' ? normalized.op : '?';
    problems.push({ code: 'invalid_operation', index, op, detail: describeZodError(parsed.error) });
  });
  if (problems.length > 0) return { ok: false, problems };

  const goal = operations.find((op) => op.op === 'create_goal');
  return {
    ok: true,
    title:
      text(container.title, MAX_PLAN_TITLE) ||
      text(container.proposalTitle, MAX_PLAN_TITLE) ||
      (goal?.op === 'create_goal' ? goal.title.slice(0, MAX_PLAN_TITLE) : ''),
    summary: text(container.summary, MAX_PLAN_SUMMARY),
    operations,
  };
}

/** The problems in English, one per line: what the user pastes back into the chatbot to fix it. */
export function problemsForModel(problems: readonly PastedPlanProblem[]): string {
  const lines = problems.map((problem) => {
    switch (problem.code) {
      case 'empty':
        return 'The answer was empty.';
      case 'too_long':
        return 'The answer is too long.';
      case 'not_json':
        return `The answer is not valid JSON (${problem.detail}).`;
      case 'no_operations':
        return 'There is no non-empty "operations" array.';
      case 'too_many':
        return `${String(problem.count)} operations; at most ${String(MAX_OPERATIONS)} per plan — split it.`;
      case 'invalid_operation':
        return `operations[${String(problem.index)}] (${problem.op}): ${problem.detail}`;
      case 'invalid_plan':
        return problem.detail;
    }
  });
  return [
    'The app rejected the plan:',
    ...lines.map((line) => `- ${line}`),
    'Fix these problems and send the whole corrected JSON again, in the same format.',
  ].join('\n');
}
