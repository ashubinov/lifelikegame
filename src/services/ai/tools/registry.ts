/**
 * Tool plumbing (docs/ai/tools-and-proposals.md): a tool is a zod schema plus a function. The JSON
 * schema the model sees is generated from the same zod schema that validates its answer, so the two
 * cannot drift apart.
 */
import { z } from 'zod';
import type { ToolCall, ToolDefinition } from '@/domain/ai/chat';
import { describeZodError, type ProposalOperation } from '@/domain/ai/operations';
import type { Repositories } from '@/db/instance';
import type { Settings } from '@/domain/settings/schema';
import type { LogicalDate } from '@/domain/time';

/** The tool results sent back to the model are cut at this size. */
export const MAX_TOOL_RESULT_CHARS = 12_000;

/** Operations collected during one assistant turn; they become one `ai_proposals` row. */
export class ProposalDraft {
  readonly ops: ProposalOperation[] = [];
  title = '';

  add(ops: readonly ProposalOperation[]): void {
    this.ops.push(...ops);
  }

  get isEmpty(): boolean {
    return this.ops.length === 0;
  }
}

/** What a tool may read. The settings are a snapshot taken when the turn starts. */
export interface ToolEnv {
  repos: Repositories;
  settings: Settings;
  today: LogicalDate;
  timeZone: string;
  now: Date;
  draft: ProposalDraft;
}

export interface ToolSpec<S extends z.ZodType = z.ZodType> {
  name: string;
  kind: 'read' | 'propose';
  description: string;
  args: S;
  run(args: z.output<S>, env: ToolEnv): Promise<unknown>;
}

/** Keeps the types of `args` and `run` tied together while storing specs in one list. */
export function defineTool<S extends z.ZodType>(spec: ToolSpec<S>): ToolSpec {
  return spec;
}

/**
 * The name the model sees for every `title` field. Gemini (also behind OpenAI-compatible proxies)
 * drops a property called `title` from function schemas — it is a JSON Schema keyword — so the
 * model never learned the field existed and every create_* call failed with "title: expected
 * string". `runTool` maps the wire name back, and a plain `title` is still accepted.
 */
export const WIRE_TITLE_KEY = 'titleText';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Renames `title` properties (and their `required` entries) throughout a JSON schema. */
export function renameSchemaTitles(node: unknown): unknown {
  if (Array.isArray(node)) return node.map((child) => renameSchemaTitles(child));
  if (!isRecord(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) out[key] = renameSchemaTitles(value);
  const properties = out.properties;
  if (isRecord(properties) && 'title' in properties && !(WIRE_TITLE_KEY in properties)) {
    const renamed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(properties)) {
      renamed[key === 'title' ? WIRE_TITLE_KEY : key] = value;
    }
    out.properties = renamed;
    if (Array.isArray(out.required)) {
      out.required = (out.required as unknown[]).map((name) =>
        name === 'title' ? WIRE_TITLE_KEY : name,
      );
    }
  }
  return out;
}

/** Turns the wire name back into `title` in the model's arguments (a sent `title` wins). */
export function restoreTitles(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((child) => restoreTitles(child));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === WIRE_TITLE_KEY) continue;
    out[key] = restoreTitles(child);
  }
  if (WIRE_TITLE_KEY in value && !('title' in value)) out.title = value[WIRE_TITLE_KEY];
  return out;
}

/** The JSON schema of a tool's arguments, as the chat API wants it. */
export function toolDefinition(spec: ToolSpec): ToolDefinition {
  const schema = z.toJSONSchema(spec.args, {
    io: 'input',
    target: 'draft-7',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  delete schema.$schema;
  return {
    name: spec.name,
    description: spec.description,
    parameters: renameSchemaTitles(schema) as Record<string, unknown>,
  };
}

export interface ToolOutcome {
  /** The text sent back to the model. */
  content: string;
  ok: boolean;
}

function cut(text: string): string {
  if (text.length <= MAX_TOOL_RESULT_CHARS) return text;
  return `${text.slice(0, MAX_TOOL_RESULT_CHARS)}…[truncated: ask for a narrower range or a smaller limit]`;
}

/** Parses the model's argument text, runs the tool, and turns every failure into a readable answer. */
export async function runTool(
  specs: readonly ToolSpec[],
  call: ToolCall,
  env: ToolEnv,
): Promise<ToolOutcome> {
  const spec = specs.find((candidate) => candidate.name === call.name);
  if (!spec) {
    const names = specs.map((candidate) => candidate.name).join(', ');
    return fail(`Unknown tool "${call.name}". Available tools: ${names}`);
  }
  let raw: unknown;
  try {
    raw = call.arguments.trim() === '' ? {} : (JSON.parse(call.arguments) as unknown);
  } catch {
    return fail('The arguments are not valid JSON. Send a single JSON object.');
  }
  const parsed = spec.args.safeParse(restoreTitles(raw ?? {}));
  if (!parsed.success) return fail(`Invalid arguments: ${describeZodError(parsed.error)}`);
  try {
    const result = await spec.run(parsed.data, env);
    const ok = !(result && typeof result === 'object' && 'ok' in result && result.ok === false);
    return { content: cut(JSON.stringify(result ?? {})), ok };
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'The tool failed');
  }
}

function fail(message: string): ToolOutcome {
  return { content: JSON.stringify({ ok: false, error: message }), ok: false };
}
