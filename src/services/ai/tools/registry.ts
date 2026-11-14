/**
 * Tool plumbing (docs/ai/tools-and-proposals.md): a tool is a zod schema plus a function. The JSON
 * schema the model sees is generated from the same zod schema that validates its answer, so the two
 * cannot drift apart.
 */
import { z } from 'zod';
import type { ToolCall, ToolDefinition } from '@/domain/ai/chat';
import { describeZodError, type ProposalOperation } from '@/domain/ai/operations';
import { renameSchemaTitles, restoreTitles } from '@/domain/ai/wire';

export { WIRE_TITLE_KEY } from '@/domain/ai/wire';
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
