/**
 * Which fields of each operation the user can edit in the proposal card — the same ones the manual
 * forms offer. Keys may point inside `patch` (`patch.title`).
 */
import { ACHIEVEMENT_CATEGORIES, RARITIES } from '@/domain/achievements/types';
import { omitKeys, type OperationKind, type ProposalOperation } from '@/domain/ai/operations';
import { GOAL_SIZES, PROGRESS_MODES } from '@/domain/goals/types';
import { HABIT_KINDS } from '@/domain/habits/types';
import { DIFFICULTIES } from '@/domain/tasks/types';

export type FieldKind = 'text' | 'textarea' | 'date' | 'time' | 'number' | 'select' | 'bool';

export interface FieldSpec {
  key: string;
  kind: FieldKind;
  options?: readonly string[];
  /** Numeric options such as priority 0..3 are stored as numbers. */
  numeric?: boolean;
  required?: boolean;
}

const f = (key: string, kind: FieldKind, extra: Partial<FieldSpec> = {}): FieldSpec => ({
  key,
  kind,
  ...extra,
});

export const OPERATION_FIELDS: Readonly<Partial<Record<OperationKind, readonly FieldSpec[]>>> = {
  create_area: [f('name', 'text', { required: true })],
  create_goal: [
    f('title', 'text', { required: true }),
    f('why', 'textarea'),
    f('description', 'textarea'),
    f('size', 'select', { options: GOAL_SIZES }),
    f('priority', 'select', { options: ['0', '1', '2', '3'], numeric: true }),
    f('progressMode', 'select', { options: PROGRESS_MODES }),
    f('startDate', 'date'),
    f('targetDate', 'date'),
  ],
  create_milestone: [f('title', 'text', { required: true }), f('dueDate', 'date')],
  create_task: [
    f('title', 'text', { required: true }),
    f('description', 'textarea'),
    f('difficulty', 'select', { options: DIFFICULTIES }),
    f('priority', 'select', { options: ['0', '1', '2', '3'], numeric: true }),
    f('estimateMinutes', 'number'),
    f('scheduledDate', 'date'),
    f('scheduledTime', 'time'),
    f('dueDate', 'date'),
  ],
  update_task: [
    f('patch.title', 'text'),
    f('patch.difficulty', 'select', { options: DIFFICULTIES }),
    f('patch.estimateMinutes', 'number'),
    f('patch.scheduledDate', 'date'),
    f('patch.scheduledTime', 'time'),
    f('patch.dueDate', 'date'),
  ],
  create_habit: [
    f('title', 'text', { required: true }),
    f('description', 'textarea'),
    f('kind', 'select', { options: HABIT_KINDS }),
    f('target', 'number'),
    f('difficulty', 'select', { options: DIFFICULTIES }),
    f('reminderTime', 'time'),
  ],
  create_skill_tree: [f('name', 'text', { required: true }), f('description', 'textarea')],
  create_skill: [
    f('name', 'text', { required: true }),
    f('description', 'textarea'),
    f('masteryCriteria', 'textarea'),
    f('maxLevel', 'number'),
  ],
  create_skill_edge: [f('requiredLevel', 'number')],
  create_achievement: [
    f('title', 'text', { required: true }),
    f('description', 'textarea'),
    f('rarity', 'select', { options: RARITIES, required: true }),
    f('category', 'select', { options: ACHIEVEMENT_CATEGORIES }),
    f('hidden', 'bool'),
    f('xpReward', 'number'),
  ],
  update_goal: [
    f('patch.title', 'text'),
    f('patch.why', 'textarea'),
    f('patch.targetDate', 'date'),
    f('patch.startDate', 'date'),
  ],
  create_note: [f('path', 'text', { required: true }), f('content', 'textarea')],
};

type Bag = Record<string, unknown>;

/** Reads `key` (`patch.title` goes one level in). */
export function getField(op: ProposalOperation, key: string): unknown {
  const [head, tail] = key.split('.');
  const bag = op as unknown as Bag;
  if (tail === undefined || head === undefined) return bag[key];
  return (bag[head] as Bag | undefined)?.[tail];
}

/** A copy of `op` with `key` set; an empty value removes the key. */
export function setField(op: ProposalOperation, key: string, value: unknown): ProposalOperation {
  const empty = value === '' || value === null || value === undefined;
  const [head, tail] = key.split('.');
  const source = op as unknown as Bag;
  if (tail === undefined || head === undefined) {
    const rest = omitKeys(source, new Set([key]));
    return (empty ? rest : { ...rest, [key]: value }) as unknown as ProposalOperation;
  }
  const inner = omitKeys((source[head] as Bag | undefined) ?? {}, new Set([tail]));
  const patch = empty ? inner : { ...inner, [tail]: value };
  return { ...source, [head]: patch } as unknown as ProposalOperation;
}

/** The text an input shows for the field's current value. */
export function fieldText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';
}

/** The value to store for text typed into an input. */
export function parseFieldInput(spec: FieldSpec, text: string): unknown {
  if (text === '') return undefined;
  if (spec.kind === 'number' || spec.numeric) {
    const number = Number(text);
    return Number.isFinite(number) ? number : undefined;
  }
  return text;
}
