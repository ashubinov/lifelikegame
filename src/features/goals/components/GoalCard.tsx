import { Link } from '@tanstack/react-router';
import { CornerDownRight, Flag, GripVertical, ListChecks } from 'lucide-react';
import { memo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Area } from '@/domain/goals/types';
import type { GoalView } from '@/domain/goals/view';
import { cn } from '@/lib/cn';
import { Chip } from '@/ui/Chip';
import { ProgressRing } from '@/ui/ProgressRing';
import { useFormatters } from '@/ui/useFormatters';
import type { RowDragProps } from '../../tasks/components/TaskRow';
import { GoalIcon } from './GoalIcon';
import { GoalMenu } from './GoalMenu';
import { PaceBadge } from './PaceBadge';

export interface GoalCardProps {
  view: GoalView;
  area: Area | undefined;
  variant: 'card' | 'row';
  /** Shown as "↳ parent" on cards of sub-goals. */
  parentTitle?: string;
  /** Show the area chip (lists grouped by area already name the area in the header). */
  showArea?: boolean;
  /** Present for rows that can be dragged to reorder. */
  drag?: RowDragProps;
}

const percent = (value: number): number => Math.round(value * 100);

/** "5 дней осталось" / "сегодня срок" / "просрочено на 3 дня". */
function useDeadlineText(view: GoalView): { text: string; warn: boolean } | null {
  const { t } = useTranslation('goals');
  const f = useFormatters();
  const { goal, daysLeft } = view;
  if (goal.status === 'completed' && goal.completedAt) {
    return {
      text: t('card.completed_on', { date: f.timestampDate(goal.completedAt) }),
      warn: false,
    };
  }
  if (goal.targetDate === null || daysLeft === null) return null;
  if (daysLeft > 0) {
    const behind = view.pace !== null && view.pace.status !== 'on_track';
    return { text: t('card.days_left', { count: daysLeft }), warn: behind };
  }
  if (daysLeft === 0) return { text: t('card.due_today'), warn: true };
  return { text: t('card.days_overdue', { count: -daysLeft }), warn: true };
}

/** One goal as a board card or a list row (docs/features/goals.md "A goal card shows…"). */
export const GoalCard = memo(function GoalCard({
  view,
  area,
  variant,
  parentTitle,
  showArea = true,
  drag,
}: GoalCardProps): ReactElement {
  const { t } = useTranslation('goals');
  const { goal, progress, pace } = view;
  const deadline = useDeadlineText(view);
  const done = goal.status === 'completed';
  const dimmed = goal.status === 'abandoned' || goal.status === 'archived';
  const tone = done ? 'success' : pace && pace.status !== 'on_track' ? 'warning' : 'accent';

  const title = (
    <Link
      to="/goals/$goalId"
      params={{ goalId: goal.id }}
      className={cn(
        // Rows are one line; board cards are narrow, so their titles may take two.
        variant === 'row' ? 'block truncate' : 'line-clamp-2 break-words',
        'text-[14px] hover:underline focus-visible:underline',
        dimmed ? 'text-text-faint' : 'text-text',
        done && 'text-text-muted',
      )}
    >
      {goal.title}
    </Link>
  );

  const chips = (
    <>
      {showArea && area ? <Chip>{area.name}</Chip> : null}
      {goal.status !== 'active' ? (
        <Chip tone={done ? 'success' : 'neutral'}>{t(`status.${goal.status}`)}</Chip>
      ) : null}
      {goal.priority === 3 ? <Chip tone="danger">{t('card.priority_critical')}</Chip> : null}
      {goal.source === 'ai' ? <Chip tone="accent">{t('card.from_ai')}</Chip> : null}
      {pace ? <PaceBadge pace={pace} /> : null}
      {view.readyToComplete ? <Chip tone="success">{t('card.ready')}</Chip> : null}
    </>
  );

  if (variant === 'row') {
    return (
      <div
        data-sortable-row={drag ? '' : undefined}
        data-sort-id={goal.id}
        style={drag?.dragging ? { transform: `translateY(${String(drag.offsetY)}px)` } : undefined}
        className={cn(
          'group relative flex min-h-11 items-center gap-3 rounded-md px-2 py-1.5',
          'transition-colors duration-(--motion-fast) ease-app hover:bg-bg-hover/60',
          drag?.dragging && 'z-10 bg-bg-elevated shadow-md',
          drag?.dropBefore &&
            'before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-full before:bg-accent',
        )}
      >
        {drag ? (
          <span
            aria-label={t('card.drag')}
            title={t('card.drag')}
            onPointerDown={(event) => {
              drag.onGripPointerDown(event, goal.id);
            }}
            onPointerMove={drag.onGripPointerMove}
            onPointerUp={drag.onGripPointerEnd}
            onPointerCancel={drag.onGripPointerEnd}
            className="-ml-1 flex w-4 shrink-0 cursor-grab touch-none justify-center text-text-faint opacity-0 group-hover:opacity-100 active:cursor-grabbing"
          >
            <GripVertical size={14} strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : (
          <span className="-ml-1 w-4 shrink-0" aria-hidden="true" />
        )}
        <GoalIcon name={goal.icon} color={goal.color ?? area?.color} />
        <div className="min-w-0 flex-1">
          {title}
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">{chips}</div>
        </div>
        {deadline ? (
          <span
            className={cn(
              'hidden shrink-0 text-[12px] sm:block',
              deadline.warn ? 'text-warning' : 'text-text-muted',
            )}
          >
            {deadline.text}
          </span>
        ) : null}
        <RowProgress
          value={progress}
          tone={tone}
          label={t('card.progress_label', { title: goal.title })}
        />
        <GoalMenu goal={goal} />
      </div>
    );
  }

  return (
    <article
      className={cn(
        'group relative rounded-lg border border-border bg-bg-elevated p-3.5',
        'transition-colors duration-(--motion-fast) ease-app hover:border-border-strong',
        dimmed && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-3">
        <GoalIcon name={goal.icon} color={goal.color ?? area?.color} size={32} />
        <div className="min-w-0 flex-1">
          {parentTitle ? (
            <p className="mb-0.5 flex items-center gap-1 truncate text-[11px] text-text-faint">
              <CornerDownRight size={11} strokeWidth={1.75} aria-hidden="true" />
              {parentTitle}
            </p>
          ) : null}
          {title}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{chips}</div>
        </div>
        <ProgressRing
          value={progress}
          size={40}
          tone={tone}
          label={t('card.progress_label', { title: goal.title })}
        >
          {percent(progress)}%
        </ProgressRing>
        <div className="-mt-1 -mr-1.5">
          <GoalMenu goal={goal} />
        </div>
      </div>

      <dl className="mt-3 space-y-1 text-[12px] text-text-muted">
        {deadline ? (
          <div className="flex items-center justify-between gap-3">
            <dt className="sr-only">{t('card.deadline')}</dt>
            <dd className={cn(deadline.warn && 'text-warning')}>{deadline.text}</dd>
          </div>
        ) : goal.status === 'active' ? (
          <div>
            <dt className="sr-only">{t('card.deadline')}</dt>
            <dd className="text-text-faint">{t('card.no_deadline')}</dd>
          </div>
        ) : null}
        {view.nextMilestone && goal.status === 'active' ? (
          <div className="flex items-center gap-1.5">
            <dt className="shrink-0 text-text-faint">
              <Flag size={11} strokeWidth={1.75} aria-label={t('card.next_milestone')} />
            </dt>
            <dd className="truncate">{view.nextMilestone.title}</dd>
          </div>
        ) : null}
        {view.plannedToday > 0 || view.plannedWeek > 0 ? (
          <div className="flex items-center gap-1.5">
            <dt className="shrink-0 text-text-faint">
              <ListChecks size={11} strokeWidth={1.75} aria-label={t('card.planned')} />
            </dt>
            <dd>
              {t('card.planned_summary', { today: view.plannedToday, week: view.plannedWeek })}
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
});

function RowProgress({
  value,
  tone,
  label,
}: {
  value: number;
  tone: 'accent' | 'warning' | 'success';
  label: string;
}): ReactElement {
  const color = { accent: 'bg-accent', warning: 'bg-warning', success: 'bg-success' }[tone];
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent(value)}
      className="flex w-28 shrink-0 items-center gap-2"
    >
      <span className="h-1 flex-1 overflow-hidden rounded-full bg-border">
        <span
          className={cn(
            'block h-full rounded-full transition-[width] duration-(--motion-slow)',
            color,
          )}
          style={{ width: `${String(percent(value))}%` }}
        />
      </span>
      <span className="tabular w-8 text-right text-[12px] text-text-muted">{percent(value)}%</span>
    </div>
  );
}
