/**
 * Layout of the goals timeline (docs/features/goals.md "Timeline"): horizontal bars from the
 * start date to the target date, milestones as diamonds, a "today" line, zoom by month or
 * quarter. Pure geometry in pixels — the component only renders it.
 */
import { addDays, addMonths, diffDays, makeLogicalDate, type LogicalDate } from '../time';
import type { Milestone } from './types';
import type { GoalView } from './view';

export const TIMELINE_ZOOMS = ['month', 'quarter'] as const;
export type TimelineZoom = (typeof TIMELINE_ZOOMS)[number];

/** Horizontal scale: pixels per calendar day. */
export const PX_PER_DAY: Record<TimelineZoom, number> = { month: 6, quarter: 2 };

/** A bar is never narrower than this, so a one-day goal stays visible and clickable. */
export const MIN_BAR_WIDTH = 8;

export interface TimelineTick {
  date: LogicalDate;
  left: number;
  /** Year / quarter boundaries are drawn stronger than plain month starts. */
  major: boolean;
}

export interface TimelineMilestone {
  id: string;
  title: string;
  left: number;
  done: boolean;
}

export interface TimelineRow {
  view: GoalView;
  depth: number;
  left: number;
  width: number;
  startDate: LogicalDate;
  endDate: LogicalDate;
  milestones: TimelineMilestone[];
}

export interface TimelineModel {
  startDate: LogicalDate;
  endDate: LogicalDate;
  /** Total content width in pixels. */
  width: number;
  pxPerDay: number;
  ticks: TimelineTick[];
  /** `null` when today is outside the range. */
  todayLeft: number | null;
  rows: TimelineRow[];
  /** Goals without a target date cannot be drawn as a bar. */
  undated: GoalView[];
}

export interface TimelineGoal {
  view: GoalView;
  depth: number;
  /** Logical date of creation, the fallback start. */
  createdDate: LogicalDate;
}

const firstOfMonth = (date: LogicalDate): LogicalDate => `${date.slice(0, 7)}-01`;

/** First day of the month containing `date`, moved back to the quarter start (Jan/Apr/Jul/Oct). */
function firstOfQuarter(date: LogicalDate): LogicalDate {
  const month = Number(date.slice(5, 7));
  const quarterMonth = Math.floor((month - 1) / 3) * 3 + 1;
  return makeLogicalDate(Number(date.slice(0, 4)), quarterMonth, 1) ?? firstOfMonth(date);
}

function startOf(goal: TimelineGoal): LogicalDate {
  return goal.view.goal.startDate ?? goal.createdDate;
}

export function buildTimeline(
  goals: readonly TimelineGoal[],
  milestones: readonly Milestone[],
  today: LogicalDate,
  zoom: TimelineZoom,
): TimelineModel {
  const pxPerDay = PX_PER_DAY[zoom];
  const dated = goals.filter((goal) => goal.view.goal.targetDate !== null);
  const undated = goals.filter((goal) => goal.view.goal.targetDate === null).map((g) => g.view);

  // The visible range: every dated goal and today, with some air around it.
  let first = addDays(today, -30);
  let last = addDays(today, 150);
  if (dated.length > 0) {
    const starts = dated.map(startOf);
    const ends = dated.map((goal) => goal.view.goal.targetDate ?? today);
    first = [...starts, today].reduce((min, date) => (date < min ? date : min));
    last = [...ends, today].reduce((max, date) => (date > max ? date : max));
    first = addDays(first, -14);
    last = addDays(last, 30);
  }
  const rangeStart = zoom === 'quarter' ? firstOfQuarter(first) : firstOfMonth(first);
  const rangeEnd =
    zoom === 'quarter' ? addMonths(firstOfQuarter(last), 3) : addMonths(firstOfMonth(last), 1);

  const x = (date: LogicalDate): number => diffDays(rangeStart, date) * pxPerDay;

  const step = zoom === 'quarter' ? 3 : 1;
  const ticks: TimelineTick[] = [];
  for (let date = rangeStart; date < rangeEnd; date = addMonths(date, step)) {
    const month = Number(date.slice(5, 7));
    ticks.push({
      date,
      left: x(date),
      major: zoom === 'quarter' ? month === 1 : month === 1 || month % 3 === 1,
    });
  }

  const milestonesByGoal = new Map<string, Milestone[]>();
  for (const milestone of milestones) {
    if (milestone.dueDate === null) continue;
    const list = milestonesByGoal.get(milestone.goalId) ?? [];
    list.push(milestone);
    milestonesByGoal.set(milestone.goalId, list);
  }

  const rows: TimelineRow[] = dated.map((goal) => {
    const start = startOf(goal);
    const target = goal.view.goal.targetDate ?? start;
    const end = target < start ? start : target;
    const left = x(start);
    const width = Math.max(MIN_BAR_WIDTH, x(end) - left + pxPerDay);
    return {
      view: goal.view,
      depth: goal.depth,
      left,
      width,
      startDate: start,
      endDate: end,
      milestones: (milestonesByGoal.get(goal.view.goal.id) ?? [])
        .filter((m) => m.dueDate !== null && m.dueDate >= rangeStart && m.dueDate < rangeEnd)
        .map((m) => ({
          id: m.id,
          title: m.title,
          left: x(m.dueDate ?? start),
          done: m.status === 'done',
        })),
    };
  });

  return {
    startDate: rangeStart,
    endDate: rangeEnd,
    width: Math.max(0, x(rangeEnd)),
    pxPerDay,
    ticks,
    todayLeft: today >= rangeStart && today < rangeEnd ? x(today) + pxPerDay / 2 : null,
    rows,
    undated,
  };
}
