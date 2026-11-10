/**
 * The no-tools fallback (docs/ai/providers.md "No-tools fallback"): when no available provider
 * supports tool calls, the agent asks for ONE JSON object instead and the data it would have read
 * is placed in the prompt up front.
 */
import { ACHIEVEMENT_CATEGORIES, RARITIES } from '@/domain/achievements/types';
import { operationSchema } from '@/domain/ai/operations';
import { GOAL_SIZES, PROGRESS_MODES } from '@/domain/goals/types';
import { DIFFICULTIES } from '@/domain/tasks/types';

/** `create_task: tempId?, title, …` — generated from the schemas, so it cannot go stale. */
export function describeOperationShapes(): string {
  return operationSchema.options
    .map((option) => {
      const shape = option.shape as Record<
        string,
        { safeParse(value: unknown): { success: boolean } }
      >;
      const fields = Object.entries(shape)
        .filter(([key]) => key !== 'op')
        .map(([key, schema]) => (schema.safeParse(undefined).success ? `${key}?` : key));
      const tag = (option.shape.op as unknown as { value: string }).value;
      return `  {"op":"${tag}", ${fields.join(', ')}}`;
    })
    .join('\n');
}

export function jsonModeInstructions(): string {
  return [
    'TOOLS ARE NOT AVAILABLE in this conversation. You cannot call functions. The data you would normally read is given below in <data> blocks.',
    'Reply with EXACTLY ONE JSON object and nothing else: {"reply": string, "proposal": ProposalOperation[] | null}.',
    '"reply" is your message to the user (Markdown, in the user\'s language). "proposal" is null unless you suggest changes; then it is a list of operations, in dependency order (a goal before its milestones and tasks).',
    'Operation shapes (a trailing ? means optional); refs are temp ids like "$g1" defined earlier in the list, or real ids from the data:',
    describeOperationShapes(),
    `Values: difficulty ${DIFFICULTIES.join('|')}; size ${GOAL_SIZES.join('|')}; progressMode ${PROGRESS_MODES.join('|')}; rarity ${RARITIES.join('|')}; category ${ACHIEVEMENT_CATEGORIES.join('|')}; dates YYYY-MM-DD; times HH:mm.`,
    'At most 60 operations. Never claim that something was created: say that you proposed it.',
  ].join('\n');
}
