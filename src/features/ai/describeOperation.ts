/** One-line descriptions of proposal operations for the card. */
import type { TFunction } from 'i18next';
import { definedRef, type ProposalOperation } from '@/domain/ai/operations';

export interface OperationLine {
  /** The headline: a title or name. */
  title: string;
  /** Short facts next to it: a date, an estimate, a rarity. */
  details: string[];
}

/** What the descriptions need from the UI: a date formatter and the names behind temp ids. */
export interface DescribeContext {
  shortDate: (date: string) => string;
  /** `$s1` → "Ownership", so a prerequisite reads "Syntax → Ownership". */
  names: ReadonlyMap<string, string>;
}

const NAMED_FIELD = {
  create_area: 'name',
  create_goal: 'title',
  create_milestone: 'title',
  create_task: 'title',
  create_habit: 'title',
  create_skill_tree: 'name',
  create_skill: 'name',
  create_achievement: 'title',
} as const;

/** The display name of everything a proposal defines with a temp id. */
export function nameMap(ops: readonly ProposalOperation[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const op of ops) {
    const own = definedRef(op);
    const field = NAMED_FIELD[op.op as keyof typeof NAMED_FIELD] as string | undefined;
    if (!own || !field) continue;
    const value = (op as unknown as Record<string, unknown>)[field];
    if (typeof value === 'string') names.set(own.id, value);
  }
  return names;
}

export function describeOperation(
  op: ProposalOperation,
  t: TFunction<'ai'>,
  context: DescribeContext,
): OperationLine {
  const details: string[] = [];
  const add = (value: string | number | null | undefined): void => {
    if (value !== undefined && value !== null && value !== '') details.push(String(value));
  };
  const date = (value: string): string => context.shortDate(value);
  const difficulty = (value: string): string =>
    (t as unknown as (key: string) => string)(`proposal.difficulty.${value}`);
  const nameOf = (ref: string): string => context.names.get(ref) ?? ref;

  switch (op.op) {
    case 'create_area':
      return { title: op.name, details };
    case 'create_goal':
      add(op.areaName);
      if (op.targetDate) add(t('proposal.until', { date: date(op.targetDate) }));
      return { title: op.title, details };
    case 'create_milestone':
      if (op.dueDate) add(t('proposal.until', { date: date(op.dueDate) }));
      return { title: op.title, details };
    case 'create_task':
      if (op.scheduledDate) add(date(op.scheduledDate));
      add(op.scheduledTime);
      if (op.estimateMinutes) add(t('proposal.minutes', { count: op.estimateMinutes }));
      if (op.difficulty) add(difficulty(op.difficulty));
      return { title: op.title, details };
    case 'update_task':
      add(op.patch.title);
      if (op.patch.scheduledDate) {
        add(t('proposal.moved_to', { date: date(op.patch.scheduledDate) }));
      }
      if (op.patch.difficulty) add(difficulty(op.patch.difficulty));
      if (op.patch.estimateMinutes) add(t('proposal.minutes', { count: op.patch.estimateMinutes }));
      return { title: t('proposal.task_change'), details };
    case 'set_task_status':
      return { title: t('proposal.task_cancel'), details };
    case 'create_habit':
      add(op.schedule ? t(`proposal.schedule.${op.schedule.type}`) : t('proposal.schedule.daily'));
      add(op.kind && op.kind !== 'boolean' ? op.kind : null);
      return { title: op.title, details };
    case 'create_skill_tree':
      return { title: op.name, details };
    case 'create_skill':
      add(op.masteryCriteria);
      return { title: op.name, details };
    case 'create_skill_edge':
      if (op.requiredLevel && op.requiredLevel > 1) {
        add(t('proposal.level', { level: op.requiredLevel }));
      }
      return { title: `${nameOf(op.fromRef)} → ${nameOf(op.toRef)}`, details };
    case 'create_achievement':
      add(t(`proposal.rarity.${op.rarity}`));
      if (op.hidden) add(t('proposal.hidden'));
      add(op.xpReward ? `${String(op.xpReward)} XP` : null);
      return { title: op.title, details };
    case 'update_goal':
      if (op.patch.targetDate) add(t('proposal.until', { date: date(op.patch.targetDate) }));
      add(op.patch.title);
      return { title: t('proposal.goal_change'), details };
    case 'create_note':
      return { title: op.path, details };
    case 'memory_update':
      for (const fact of op.add ?? []) add(`+ ${fact}`);
      for (const fact of op.remove ?? []) add(`− ${fact}`);
      return { title: t('proposal.memory_change'), details };
  }
}
