import { Link } from '@tanstack/react-router';
import { useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { GoalForest } from '@/domain/goals/filter';
import { buildTimeline, type TimelineGoal, type TimelineZoom } from '@/domain/goals/timeline';
import type { Area, Milestone } from '@/domain/goals/types';
import type { GoalView } from '@/domain/goals/view';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Chip } from '@/ui/Chip';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';

/** Width of the sticky goal-name column. */
const LABEL_WIDTH = 220;
const ROW_HEIGHT = 36;

interface GoalTimelineViewProps {
  forest: GoalForest;
  milestones: readonly Milestone[];
  areas: readonly Area[];
  today: LogicalDate;
  zoom: TimelineZoom;
  onZoomChange: (zoom: TimelineZoom) => void;
  /** The logical date a goal was created on (its bar starts there without a start date). */
  createdDateOf: (goal: GoalView['goal']) => LogicalDate;
}

/** Depth-first order with depth, so sub-goals sit right under their parent. */
function flattenForest(forest: GoalForest, createdDateOf: (goal: GoalView['goal']) => LogicalDate) {
  const result: TimelineGoal[] = [];
  const visit = (view: GoalView, depth: number): void => {
    result.push({ view, depth, createdDate: createdDateOf(view.goal) });
    for (const child of forest.children.get(view.goal.id) ?? []) visit(child, depth + 1);
  };
  for (const root of forest.roots) visit(root, 0);
  return result;
}

const utc = (date: LogicalDate): Date => new Date(`${date}T00:00:00Z`);

/**
 * Horizontal bars from the start to the target date, milestones as diamonds, a "today" line and
 * zoom by month or quarter (docs/features/goals.md "Timeline"). Geometry comes from the domain;
 * this component only paints it.
 */
export function GoalTimelineView({
  forest,
  milestones,
  areas,
  today,
  zoom,
  onZoomChange,
  createdDateOf,
}: GoalTimelineViewProps): ReactElement {
  const { t } = useTranslation('goals');
  const f = useFormatters();
  const areasById = useMemo(() => new Map(areas.map((area) => [area.id, area])), [areas]);

  const model = useMemo(
    () => buildTimeline(flattenForest(forest, createdDateOf), milestones, today, zoom),
    [forest, milestones, today, zoom, createdDateOf],
  );

  const tickLabel = (date: LogicalDate): string => {
    const d = utc(date);
    if (zoom === 'quarter') {
      const quarter = Math.floor(d.getUTCMonth() / 3) + 1;
      return `${t('timeline.quarter', { n: quarter })} ${String(d.getUTCFullYear())}`;
    }
    const month = new Intl.DateTimeFormat(f.locale, { month: 'short', timeZone: 'UTC' }).format(d);
    return d.getUTCMonth() === 0 ? `${month} ${String(d.getUTCFullYear())}` : month;
  };

  const height = model.rows.length * ROW_HEIGHT;

  // Open on "today" instead of the left edge of the range (and again when the zoom changes).
  const scrollerRef = useRef<HTMLDivElement>(null);
  const todayLeft = model.todayLeft;
  const hasRows = model.rows.length > 0;
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || todayLeft === null) return;
    scroller.scrollLeft = Math.max(0, LABEL_WIDTH + todayLeft - scroller.clientWidth / 2);
  }, [todayLeft, zoom, hasRows]);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[12px] text-text-muted">{t('timeline.hint')}</p>
        <SegmentedControl
          aria-label={t('timeline.zoom')}
          value={zoom}
          onValueChange={onZoomChange}
          options={[
            { value: 'month', label: t('timeline.zoom_month') },
            { value: 'quarter', label: t('timeline.zoom_quarter') },
          ]}
        />
      </div>

      {model.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-[13px] text-text-muted">
          {t('timeline.empty')}
        </p>
      ) : (
        <div
          ref={scrollerRef}
          className="overflow-x-auto rounded-lg border border-border bg-bg-elevated"
          role="region"
          aria-label={t('timeline.region')}
          tabIndex={0}
        >
          <div className="relative" style={{ width: LABEL_WIDTH + model.width }}>
            {/* Header with the month / quarter labels. */}
            <div className="flex border-b border-border">
              <div
                className="sticky left-0 z-20 shrink-0 border-r border-border bg-bg-elevated"
                style={{ width: LABEL_WIDTH, height: 28 }}
              />
              <div className="relative h-7 shrink-0" style={{ width: model.width }}>
                {model.ticks.map((tick) => (
                  <span
                    key={tick.date}
                    className={cn(
                      'absolute top-0 flex h-full items-center border-l pl-1.5 text-[11px] whitespace-nowrap',
                      tick.major
                        ? 'border-border-strong text-text-muted'
                        : 'border-border text-text-faint',
                    )}
                    style={{ left: tick.left }}
                  >
                    {tickLabel(tick.date)}
                  </span>
                ))}
              </div>
            </div>

            {/* Faint vertical grid and the today line sit behind / above the rows. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-7"
              style={{ left: LABEL_WIDTH, width: model.width, height }}
            >
              {model.ticks.map((tick) => (
                <span
                  key={tick.date}
                  className="absolute inset-y-0 w-px bg-border/60"
                  style={{ left: tick.left }}
                />
              ))}
              {model.todayLeft !== null ? (
                <span
                  className="absolute inset-y-0 z-10 w-px bg-accent"
                  style={{ left: model.todayLeft }}
                  data-testid="timeline-today"
                />
              ) : null}
            </div>

            {model.rows.map((row) => {
              const { goal } = row.view;
              const color =
                goal.color ?? (goal.areaId ? areasById.get(goal.areaId)?.color : null) ?? null;
              const barColor = color ?? 'var(--accent)';
              const done = goal.status === 'completed';
              return (
                <div
                  key={goal.id}
                  className="flex border-b border-border/60 last:border-b-0"
                  style={{ height: ROW_HEIGHT }}
                >
                  <div
                    className="sticky left-0 z-20 flex shrink-0 items-center border-r border-border bg-bg-elevated pr-2"
                    style={{ width: LABEL_WIDTH, paddingLeft: 10 + row.depth * 14 }}
                  >
                    <Link
                      to="/goals/$goalId"
                      params={{ goalId: goal.id }}
                      className={cn(
                        'truncate text-[13px] hover:underline',
                        done ? 'text-text-muted' : 'text-text',
                      )}
                    >
                      {goal.title}
                    </Link>
                  </div>
                  <div className="relative shrink-0" style={{ width: model.width }}>
                    <div
                      className="absolute top-1/2 h-4 -translate-y-1/2 overflow-hidden rounded-md"
                      style={{
                        left: row.left,
                        width: row.width,
                        backgroundColor: `color-mix(in srgb, ${barColor} 22%, transparent)`,
                        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${barColor} 45%, transparent)`,
                      }}
                      title={t('timeline.bar_title', {
                        title: goal.title,
                        start: f.patternDate(row.startDate),
                        end: f.patternDate(row.endDate),
                        progress: Math.round(row.view.progress * 100),
                      })}
                    >
                      <span
                        className="block h-full"
                        style={{
                          width: `${String(Math.round(row.view.progress * 100))}%`,
                          backgroundColor: `color-mix(in srgb, ${barColor} 60%, transparent)`,
                        }}
                      />
                    </div>
                    {row.milestones.map((milestone) => (
                      <span
                        key={milestone.id}
                        title={milestone.title}
                        className={cn(
                          'absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border',
                          milestone.done
                            ? 'border-success bg-success'
                            : 'border-border-strong bg-bg-elevated',
                        )}
                        style={{ left: milestone.left }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {model.undated.length > 0 ? (
        <section className="mt-5" aria-label={t('timeline.undated')}>
          <h2 className="mb-2 text-[12px] font-medium tracking-wider text-text-faint uppercase">
            {t('timeline.undated')}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {model.undated.map((view) => (
              <li key={view.goal.id}>
                <Link to="/goals/$goalId" params={{ goalId: view.goal.id }}>
                  <Chip className="h-6 px-2 text-[12px] hover:bg-bg-active">{view.goal.title}</Chip>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
