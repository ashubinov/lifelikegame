import { makeArea, makeGoal, makeMilestone } from '@tests/utils/factories';
import { describe, expect, it } from 'vitest';
import { DEFAULT_XP_RULES } from '../gamification/xp';
import {
  buildForest,
  DEFAULT_GOAL_FILTER,
  filterGoals,
  groupRoots,
  isDefaultFilter,
  NO_AREA,
  sortViews,
} from './filter';
import { buildTimeline, MIN_BAR_WIDTH, PX_PER_DAY, type TimelineGoal } from './timeline';
import type { Goal } from './types';
import { buildGoalViews, milestoneTaskProgress, type GoalView } from './view';

const TODAY = '2026-11-10';
const toLogicalDate = (iso: string): string => iso.slice(0, 10);

function views(
  goals: Goal[],
  extra: Partial<Parameters<typeof buildGoalViews>[0]> = {},
): GoalView[] {
  const map = buildGoalViews(
    {
      goals,
      milestones: [],
      taskRows: [],
      planned: [],
      today: TODAY,
      difficultyBase: DEFAULT_XP_RULES.difficultyBase,
      ...extra,
    },
    { toLogicalDate },
  );
  return goals.map((goal) => map.get(goal.id)!);
}

describe('buildGoalViews', () => {
  it('computes progress, milestones, planned counts and the next milestone', () => {
    const goal = makeGoal({ id: 'g', progressMode: 'milestones', targetDate: '2026-12-10' });
    const [view] = views([goal], {
      milestones: [
        makeMilestone({ goalId: 'g', title: 'second', sortOrder: 2 }),
        makeMilestone({ goalId: 'g', title: 'first', sortOrder: 1, status: 'done' }),
        makeMilestone({ goalId: 'g', title: 'third', sortOrder: 3 }),
      ],
      taskRows: [{ goalId: 'g', milestoneId: null, done: true, difficulty: 'easy', count: 2 }],
      planned: [{ goalId: 'g', today: 1, week: 3 }],
    });
    expect(view).toMatchObject({
      progress: 1 / 3,
      milestonesDone: 1,
      milestonesTotal: 3,
      plannedToday: 1,
      plannedWeek: 3,
      daysLeft: 30,
      readyToComplete: false,
    });
    expect(view?.nextMilestone?.title).toBe('second');
    expect(view?.tasks.done).toBe(2);
  });

  it('uses the creation date as the start when the goal has none, for the pace', () => {
    const goal = makeGoal({
      createdAt: '2026-11-01T08:00:00.000Z',
      targetDate: '2026-11-21',
      progressMode: 'manual',
      manualProgress: 0,
    });
    const [view] = views([goal]);
    // Day 9 of 20 → 45% expected, 0% done.
    expect(view?.pace).toMatchObject({ expected: 0.45, status: 'behind' });
  });

  it('only paces active goals that have a deadline', () => {
    const base = { targetDate: '2026-12-01', startDate: '2026-11-01' };
    const result = views([
      makeGoal({ ...base }),
      makeGoal({ ...base, status: 'paused' }),
      makeGoal({ ...base, status: 'completed' }),
      makeGoal({ status: 'active' }),
    ]);
    expect(result.map((view) => view.pace !== null)).toEqual([true, false, false, false]);
  });

  it('marks an open goal at 100% as ready to complete, but not a finished one', () => {
    const [open, done] = views([
      makeGoal({ progressMode: 'manual', manualProgress: 1 }),
      makeGoal({ progressMode: 'manual', manualProgress: 1, status: 'completed' }),
    ]);
    expect(open?.readyToComplete).toBe(true);
    expect(done?.readyToComplete).toBe(false);
    expect(done?.progress).toBe(1);
  });

  it('rolls sub-goals up into the parent', () => {
    const parent = makeGoal({ id: 'p', includeSubgoals: true });
    const child = makeGoal({
      id: 'c',
      parentGoalId: 'p',
      progressMode: 'manual',
      manualProgress: 0.6,
    });
    const [p] = views([parent, child]);
    expect(p?.progress).toBeCloseTo(0.6);
  });

  it('summarises a milestone’s tasks', () => {
    expect(milestoneTaskProgress(undefined)).toEqual({ done: 0, total: 0, progress: 0 });
    expect(milestoneTaskProgress({ done: 1, total: 4, weightDone: 10, weightTotal: 40 })).toEqual({
      done: 1,
      total: 4,
      progress: 0.25,
    });
  });
});

describe('filtering', () => {
  const a = makeArea({ id: 'a', sortOrder: 2 });
  const b = makeArea({ id: 'b', sortOrder: 1 });
  const all = views([
    makeGoal({
      id: '1',
      title: 'Выучить английский',
      areaId: 'a',
      priority: 3,
      targetDate: '2026-12-01',
      progressMode: 'manual',
      manualProgress: 0.2,
    }),
    makeGoal({
      id: '2',
      title: 'Пробежать марафон',
      areaId: 'b',
      priority: 1,
      source: 'ai',
      progressMode: 'manual',
      manualProgress: 0.8,
    }),
    makeGoal({
      id: '3',
      title: 'Накопить подушку',
      areaId: null,
      status: 'paused',
      priority: 2,
      targetDate: '2026-11-20',
    }),
    makeGoal({ id: '4', title: 'Старая идея', status: 'abandoned' }),
    makeGoal({ id: '5', title: 'Сделано', status: 'completed', areaId: 'a' }),
  ]);
  const ids = (list: GoalView[]): string[] => list.map((view) => view.goal.id);

  it('hides abandoned and archived goals by default', () => {
    expect(isDefaultFilter(DEFAULT_GOAL_FILTER)).toBe(true);
    expect(ids(filterGoals(all, DEFAULT_GOAL_FILTER))).toEqual(['1', '2', '3', '5']);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, status: 'all' }))).toHaveLength(5);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, status: 'abandoned' }))).toEqual(['4']);
  });

  it('filters by area, including "no area"', () => {
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, areaId: 'a' }))).toEqual(['1', '5']);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, areaId: NO_AREA }))).toEqual(['3']);
  });

  it('filters by priority, deadline, source and text (ё/е and case insensitive)', () => {
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, priority: 3 }))).toEqual(['1']);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, hasDeadline: true }))).toEqual([
      '1',
      '3',
    ]);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, hasDeadline: false }))).toEqual([
      '2',
      '5',
    ]);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, source: 'ai' }))).toEqual(['2']);
    expect(ids(filterGoals(all, { ...DEFAULT_GOAL_FILTER, text: 'МАРАФОН' }))).toEqual(['2']);
    expect(isDefaultFilter({ ...DEFAULT_GOAL_FILTER, text: 'x' })).toBe(false);
  });

  it('sorts by deadline (undated last), progress (highest first) and priority', () => {
    expect(ids(sortViews(all, 'deadline')).slice(0, 2)).toEqual(['3', '1']);
    expect(ids(sortViews(all, 'progress'))[0]).toBe('5');
    expect(ids(sortViews(all, 'priority')).slice(0, 3)).toEqual(['1', '3', '2']);
    expect(ids(sortViews(all, 'manual'))).toEqual(['1', '2', '3', '4', '5']);
  });

  it('groups roots by area in the areas’ order, with "no area" last and open goals first', () => {
    const groups = groupRoots(
      buildForest(filterGoals(all, DEFAULT_GOAL_FILTER), 'manual').roots,
      'area',
      [a, b],
    );
    expect(groups.map((group) => group.key)).toEqual(['b', 'a', NO_AREA]);
    expect(ids(groups[1]?.roots ?? [])).toEqual(['1', '5']); // active before completed
  });

  it('groups roots by status and leaves empty groups out', () => {
    const groups = groupRoots(buildForest(all, 'manual').roots, 'status', [a, b]);
    expect(groups.map((group) => group.key)).toEqual([
      'active',
      'paused',
      'completed',
      'abandoned',
    ]);
  });

  it('makes a goal whose parent was filtered out a root, and nests the rest', () => {
    const parent = makeGoal({ id: 'p', status: 'active' });
    const child = makeGoal({ id: 'c', parentGoalId: 'p', status: 'active' });
    const all2 = views([parent, child]);
    const forest = buildForest(all2, 'manual');
    expect(ids(forest.roots)).toEqual(['p']);
    expect(ids(forest.children.get('p') ?? [])).toEqual(['c']);
    const onlyChild = buildForest(
      all2.filter((view) => view.goal.id === 'c'),
      'manual',
    );
    expect(ids(onlyChild.roots)).toEqual(['c']);
  });
});

describe('timeline layout', () => {
  const dated = (
    id: string,
    startDate: string | null,
    targetDate: string | null,
  ): TimelineGoal => ({
    view: views([makeGoal({ id, startDate, targetDate })])[0]!,
    depth: 0,
    createdDate: '2026-11-01',
  });

  it('draws a bar from start to target on a day scale and a today line', () => {
    const model = buildTimeline([dated('g', '2026-11-05', '2026-11-14')], [], TODAY, 'month');
    const row = model.rows[0];
    expect(model.pxPerDay).toBe(PX_PER_DAY.month);
    expect(row?.width).toBe(10 * PX_PER_DAY.month); // 5th … 14th inclusive
    expect(model.startDate <= '2026-10-22').toBe(true);
    expect(model.todayLeft).not.toBeNull();
    // The bar starts 5 days after the 5th-of-month offset of today's marker minus 5 days.
    const todayCentre = (model.todayLeft ?? 0) - PX_PER_DAY.month / 2;
    expect(todayCentre - (row?.left ?? 0)).toBe(5 * PX_PER_DAY.month);
  });

  it('falls back to the creation date and lists goals without a deadline separately', () => {
    const model = buildTimeline(
      [dated('a', null, '2026-12-01'), dated('b', null, null)],
      [],
      TODAY,
      'month',
    );
    expect(model.rows.map((row) => row.view.goal.id)).toEqual(['a']);
    expect(model.rows[0]?.startDate).toBe('2026-11-01');
    expect(model.undated.map((view) => view.goal.id)).toEqual(['b']);
  });

  it('keeps even a one-day or backwards goal visible', () => {
    const model = buildTimeline(
      [dated('a', '2026-11-05', '2026-11-05'), dated('b', '2026-11-20', '2026-11-10')],
      [],
      TODAY,
      'quarter',
    );
    for (const row of model.rows) expect(row.width).toBeGreaterThanOrEqual(MIN_BAR_WIDTH);
    expect(model.rows[1]?.endDate).toBe('2026-11-20');
  });

  it('places milestone diamonds by due date and skips undated ones', () => {
    const goal = dated('g', '2026-11-01', '2026-12-01');
    const model = buildTimeline(
      [goal],
      [
        makeMilestone({ goalId: 'g', dueDate: '2026-11-11', status: 'done' }),
        makeMilestone({ goalId: 'g', dueDate: null }),
      ],
      TODAY,
      'month',
    );
    const [diamond] = model.rows[0]?.milestones ?? [];
    expect(model.rows[0]?.milestones).toHaveLength(1);
    expect(diamond?.done).toBe(true);
    expect((diamond?.left ?? 0) - (model.rows[0]?.left ?? 0)).toBe(10 * PX_PER_DAY.month);
  });

  it('ticks on month starts (and quarter starts when zoomed out)', () => {
    const goal = dated('g', '2026-01-10', '2026-09-20');
    const months = buildTimeline([goal], [], TODAY, 'month');
    expect(months.ticks.every((tick) => tick.date.endsWith('-01'))).toBe(true);
    const quarters = buildTimeline([goal], [], TODAY, 'quarter');
    expect(quarters.ticks.map((tick) => tick.date.slice(5))).toEqual(
      expect.arrayContaining(['01-01', '04-01', '07-01']),
    );
    expect(
      quarters.ticks.every((tick) => ['01', '04', '07', '10'].includes(tick.date.slice(5, 7))),
    ).toBe(true);
  });

  it('shows a sensible default range when nothing has a deadline', () => {
    const model = buildTimeline([], [], TODAY, 'month');
    expect(model.rows).toEqual([]);
    expect(model.todayLeft).not.toBeNull();
    expect(model.width).toBeGreaterThan(0);
  });

  it('lays out 50 goals in a blink', () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      dated(`g${String(index)}`, '2026-10-01', `2027-0${String((index % 9) + 1)}-15`),
    );
    const started = performance.now();
    const model = buildTimeline(many, [], TODAY, 'month');
    expect(model.rows).toHaveLength(50);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
