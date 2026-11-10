import { useNavigate } from '@tanstack/react-router';
import {
  Brain,
  ChevronDown,
  ChevronRight,
  Flag,
  ListChecks,
  NotebookText,
  Repeat,
  Target,
  Network,
  Trophy,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  countOperations,
  dependentsOf,
  operationGroup,
  type OperationGroup,
  type ProposalOperation,
  type SummaryKey,
} from '@/domain/ai/operations';
import type { AiProposalRecord } from '@/domain/ai/types';
import { startOfWeek, endOfWeek } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { useFormatters } from '@/ui/useFormatters';
import { useSetting } from '../../settings/hooks';
import { aiActions } from '../actions';
import { nameMap } from '../describeOperation';
import { useAiUi } from '../store';
import { Markdown } from './Markdown';
import { ProposalOpRow } from './ProposalOpRow';
import { RevertDialog } from './RevertDialog';
import { SkillTreePreview } from './SkillTreePreview';

const GROUP_ORDER: readonly OperationGroup[] = [
  'goal',
  'milestones',
  'tasks',
  'habits',
  'skills',
  'achievements',
  'notes',
  'memory',
];

const GROUP_ICONS: Record<OperationGroup, LucideIcon> = {
  goal: Target,
  milestones: Flag,
  tasks: ListChecks,
  habits: Repeat,
  skills: Network,
  achievements: Trophy,
  notes: NotebookText,
  memory: Brain,
};

const COUNT_ORDER: readonly SummaryKey[] = [
  'goals',
  'milestones',
  'tasks',
  'habits',
  'trees',
  'skills',
  'edges',
  'achievements',
  'notes',
  'updates',
  'memory',
];

const OPEN_STATUSES = new Set(['pending', 'expired']);

interface IndexedOp {
  op: ProposalOperation;
  index: number;
}

/** The card for a proposal (docs/ai/tools-and-proposals.md "Proposal card UI"). */
export function ProposalCard({ proposal }: { proposal: AiProposalRecord }): ReactElement {
  const { t } = useTranslation('ai');
  const navigate = useNavigate();
  const fmt = useFormatters();
  const weekStart = useSetting('general.week_start');
  const interactive = OPEN_STATUSES.has(proposal.status);
  const ops = proposal.operations;

  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(ops.map((_, index) => index)),
  );
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revertOpen, setRevertOpen] = useState(false);
  const [pendingOff, setPendingOff] = useState<{ index: number; dependents: number[] } | null>(
    null,
  );

  const counts = useMemo(
    () => countOperations(ops, interactive ? selected : undefined),
    [ops, selected, interactive],
  );
  const results = proposal.applyResult?.ops ?? [];
  const resultByIndex = new Map(results.map((result) => [result.index, result]));

  const toggle = (index: number, checked: boolean): void => {
    if (checked) {
      setSelected((current) => new Set(current).add(index));
      return;
    }
    const dependents = dependentsOf(ops, index).filter((dependent) => selected.has(dependent));
    if (dependents.length > 0) {
      setPendingOff({ index, dependents });
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      next.delete(index);
      return next;
    });
  };

  const confirmOff = (withDependents: boolean): void => {
    if (!pendingOff) return;
    setSelected((current) => {
      const next = new Set(current);
      next.delete(pendingOff.index);
      if (withDependents) for (const dependent of pendingOff.dependents) next.delete(dependent);
      return next;
    });
    setPendingOff(null);
  };

  const apply = async (): Promise<void> => {
    setBusy(true);
    await aiActions.proposals.apply(
      proposal,
      [...selected].sort((a, b) => a - b),
    );
    setBusy(false);
  };

  const requestChange = (): void => {
    if (!proposal.conversationId) return;
    useAiUi.getState().setDraft(proposal.conversationId, t('proposal.change_prefix'));
    useAiUi.getState().requestFocus();
  };

  const names = useMemo(() => nameMap(ops), [ops]);

  const grouped = useMemo(() => {
    const map = new Map<OperationGroup, IndexedOp[]>();
    ops.forEach((op, index) => {
      const group = operationGroup(op);
      map.set(group, [...(map.get(group) ?? []), { op, index }]);
    });
    return map;
  }, [ops]);

  /** The question shown right under the row that was un-ticked. */
  const dependentsQuestion = (count: number): ReactElement => (
    <li
      role="alert"
      className="my-1 list-none rounded-md border border-warning/40 bg-warning-soft p-2.5 text-[12px]"
    >
      <p className="text-text">{t('proposal.dependents', { count })}</p>
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            confirmOff(true);
          }}
        >
          {t('proposal.uncheck_all')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            confirmOff(false);
          }}
        >
          {t('proposal.uncheck_this')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setPendingOff(null);
          }}
        >
          {t('proposal.cancel')}
        </Button>
      </div>
    </li>
  );

  const row = ({ op, index }: IndexedOp): ReactElement => {
    const result = resultByIndex.get(index);
    return (
      <Fragment key={index}>
        <ProposalOpRow
          names={names}
          op={op}
          checked={interactive ? selected.has(index) : result?.status === 'applied'}
          interactive={interactive}
          note={
            result && result.status !== 'applied'
              ? (result.error ?? t(`proposal.op_status.${result.status}`))
              : undefined
          }
          onToggle={(checked) => {
            toggle(index, checked);
          }}
          onSave={async (next) => {
            const updated = await aiActions.proposals.edit(proposal.id, index, next);
            return updated ? null : t('proposal.edit_failed');
          }}
        />
        {pendingOff?.index === index ? dependentsQuestion(pendingOff.dependents.length) : null}
      </Fragment>
    );
  };

  const weekLabel = (date: string | null | undefined): string => {
    if (!date) return t('proposal.no_date');
    return `${fmt.shortDate(startOfWeek(date, weekStart))} – ${fmt.shortDate(endOfWeek(date, weekStart))}`;
  };

  const tasksByWeek = (items: IndexedOp[]): [string, IndexedOp[]][] => {
    const weeks = new Map<string, IndexedOp[]>();
    for (const item of items) {
      const date =
        item.op.op === 'create_task'
          ? item.op.scheduledDate
          : item.op.op === 'update_task'
            ? item.op.patch.scheduledDate
            : null;
      const key = weekLabel(date);
      weeks.set(key, [...(weeks.get(key) ?? []), item]);
    }
    return [...weeks.entries()];
  };

  const appliedCounts = results.filter((result) => result.status === 'applied').length;
  const nothingSelected = selected.size === 0;
  const title = proposal.title || t('proposal.default_title');

  const created = results.flatMap((result) =>
    result.status === 'applied' && result.entityType && result.entityId ? [result] : [],
  );
  // A reverted proposal has no goal to open any more.
  const showLinks = proposal.status === 'applied' || proposal.status === 'partially_applied';
  const goalLinks = showLinks
    ? created.filter(
        (result) => result.entityType === 'goal' && ops[result.index]?.op === 'create_goal',
      )
    : [];

  return (
    <section aria-label={title} className="mt-2 rounded-lg border border-border bg-bg-elevated">
      <header className="flex items-start gap-2 px-3 py-2.5">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? t('proposal.collapse') : t('proposal.expand')}
          className="mt-0.5 text-text-faint hover:text-text"
          onClick={() => {
            setOpen((value) => !value);
          }}
        >
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13.5px] leading-snug text-text">{title}</h3>
          <p className="mt-0.5 text-[11.5px] text-text-muted">
            {interactive ? t('proposal.will_create') : t('proposal.created')}{' '}
            {COUNT_ORDER.filter((key) => counts[key] > 0)
              .map((key) => t(`proposal.counts.${key}`, { count: counts[key] }))
              .join(', ') || t('proposal.nothing')}
          </p>
        </div>
        <Chip
          tone={
            proposal.status === 'applied'
              ? 'success'
              : proposal.status === 'pending'
                ? 'accent'
                : proposal.status === 'expired'
                  ? 'warning'
                  : 'neutral'
          }
        >
          {t(`proposal.status.${proposal.status}`)}
        </Chip>
      </header>

      {open ? (
        <div className="border-t border-border px-3 py-2">
          {proposal.damaged ? (
            <p className="py-2 text-[12.5px] text-danger">{t('proposal.damaged')}</p>
          ) : null}
          {proposal.status === 'expired' ? (
            <p className="py-1 text-[12px] text-warning">{t('proposal.expired_hint')}</p>
          ) : null}

          {GROUP_ORDER.map((group) => {
            const items = grouped.get(group);
            if (!items || items.length === 0) return null;
            const Icon = GROUP_ICONS[group];
            return (
              <div key={group} className="py-1.5">
                <h4 className="mb-0.5 flex items-center gap-1.5 text-[11.5px] tracking-wide text-text-faint uppercase">
                  <Icon size={12} strokeWidth={1.75} aria-hidden="true" />
                  {t(`proposal.groups.${group}`)}
                  <span className="tabular">{items.length}</span>
                </h4>
                {group === 'tasks' ? (
                  tasksByWeek(items).map(([week, weekItems]) => (
                    <div key={week}>
                      <p className="mt-1.5 text-[11.5px] text-text-muted">{week}</p>
                      <ul>{weekItems.map(row)}</ul>
                    </div>
                  ))
                ) : (
                  <ul className="divide-y divide-border/50">{items.map(row)}</ul>
                )}
                {group === 'skills' ? (
                  <div className="mt-1.5">
                    <SkillTreePreview
                      ops={ops}
                      selected={
                        interactive
                          ? selected
                          : new Set(
                              results.filter((r) => r.status === 'applied').map((r) => r.index),
                            )
                      }
                    />
                  </div>
                ) : null}
              </div>
            );
          })}

          {proposal.summary && !interactive ? (
            <div className="mt-2 border-t border-border/60 pt-2 text-text-muted">
              <Markdown text={proposal.summary} />
            </div>
          ) : null}
        </div>
      ) : null}

      <footer
        className={cn('flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5')}
      >
        {interactive ? (
          <>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || nothingSelected || proposal.damaged}
              onClick={() => void apply()}
            >
              {proposal.status === 'expired' ? t('proposal.apply_again') : t('proposal.apply')}
            </Button>
            <Button variant="secondary" size="sm" onClick={requestChange}>
              {t('proposal.ask_change')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void aiActions.proposals.reject(proposal.id)}
            >
              {t('proposal.reject')}
            </Button>
          </>
        ) : (
          <>
            <span className="text-[12px] text-text-muted">
              {proposal.status === 'applied' || proposal.status === 'partially_applied'
                ? t('proposal.applied_summary', { done: appliedCounts, total: ops.length })
                : null}
            </span>
            {goalLinks.map((result) => (
              <Button
                key={result.entityId}
                variant="ghost"
                size="sm"
                onClick={() => {
                  void navigate({
                    to: '/goals/$goalId',
                    params: { goalId: result.entityId ?? '' },
                  });
                }}
              >
                {t('proposal.open_goal')}
              </Button>
            ))}
            {proposal.status === 'applied' || proposal.status === 'partially_applied' ? (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => {
                  setRevertOpen(true);
                }}
              >
                <Undo2 size={13} aria-hidden="true" />
                {t('proposal.revert')}
              </Button>
            ) : null}
          </>
        )}
      </footer>
      <RevertDialog proposal={proposal} open={revertOpen} onOpenChange={setRevertOpen} />
    </section>
  );
}
