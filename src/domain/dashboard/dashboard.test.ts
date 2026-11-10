import { describe, expect, it } from 'vitest';
import {
  addWidget,
  defaultLayout,
  removeWidget,
  resolveLayout,
  widgetsOn,
  withBreakpointLayout,
} from './layout';
import { dailySlot, parseQuotes, quoteIndex, rotationSlot } from './quotes';
import { buildUpcoming } from './upcoming';
import {
  DASHBOARD_COLS,
  DEFAULT_WIDGETS,
  WIDGET_IDS,
  WIDGET_SIZES,
  widgetSettingsSchema,
  DEFAULT_WIDGET_SETTINGS,
} from './widgets';

describe('widgets', () => {
  it('has a size for every widget that fits the 12 columns', () => {
    for (const id of WIDGET_IDS) {
      const size = WIDGET_SIZES[id];
      expect(size.w).toBeLessThanOrEqual(DASHBOARD_COLS.lg);
      expect(size.minW).toBeLessThanOrEqual(size.w);
      expect(size.minH).toBeLessThanOrEqual(size.h);
    }
  });

  it('keeps the default settings valid', () => {
    expect(widgetSettingsSchema.safeParse(DEFAULT_WIDGET_SETTINGS).success).toBe(true);
    expect(
      widgetSettingsSchema.safeParse({ ...DEFAULT_WIDGET_SETTINGS, upcoming: { days: 10 } })
        .success,
    ).toBe(false);
  });
});

describe('default layout', () => {
  it('is level + streak, tasks + habits, goals + upcoming, then the XP chart', () => {
    const layout = defaultLayout('lg');
    expect(layout.map((item) => [item.i, item.x, item.y])).toEqual([
      ['level_card', 0, 0],
      ['streak', 6, 0],
      ['today_tasks', 0, 4],
      ['habits_today', 6, 4],
      ['active_goals', 0, 12],
      ['upcoming', 6, 12],
      ['xp_chart', 0, 19],
    ]);
    expect(DEFAULT_WIDGETS).toHaveLength(7);
  });

  it('stacks the widgets in one column on a narrow window', () => {
    const layout = defaultLayout('sm');
    expect(layout.every((item) => item.x === 0 && item.w === DASHBOARD_COLS.sm)).toBe(true);
    const ys = layout.map((item) => item.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(new Set(ys).size).toBe(ys.length);
  });
});

describe('resolveLayout', () => {
  it('uses the default when nothing was saved', () => {
    expect(resolveLayout({}, 'lg')).toEqual(defaultLayout('lg'));
  });

  it('keeps a saved layout, even an empty one', () => {
    expect(resolveLayout({ lg: [] }, 'lg')).toEqual([]);
    const saved = { lg: [{ i: 'streak', x: 2, y: 1, w: 4, h: 4 }] };
    expect(resolveLayout(saved, 'lg')).toEqual([{ i: 'streak', x: 2, y: 1, w: 4, h: 4 }]);
  });

  it('drops unknown and duplicate widgets and pulls items back inside the grid', () => {
    const saved = {
      lg: [
        { i: 'weather', x: 0, y: 0, w: 4, h: 4 },
        { i: 'streak', x: 11, y: 0, w: 6, h: 1 },
        { i: 'streak', x: 0, y: 9, w: 3, h: 3 },
      ],
    };
    const [only, ...rest] = resolveLayout(saved, 'lg');
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ i: 'streak', w: 6, h: WIDGET_SIZES.streak.minH });
    expect((only?.x ?? 0) + (only?.w ?? 0)).toBeLessThanOrEqual(DASHBOARD_COLS.lg);
  });

  it('derives the narrow layout from the wide one in reading order', () => {
    const saved = {
      lg: [
        { i: 'xp_chart', x: 0, y: 10, w: 12, h: 6 },
        { i: 'streak', x: 6, y: 0, w: 6, h: 4 },
        { i: 'level_card', x: 0, y: 0, w: 6, h: 4 },
      ],
    };
    expect(resolveLayout(saved, 'sm').map((item) => item.i)).toEqual([
      'level_card',
      'streak',
      'xp_chart',
    ]);
  });
});

describe('adding and removing', () => {
  it('puts a new widget under everything else in its default size', () => {
    const layout = addWidget(defaultLayout('lg'), 'quote', 'lg');
    const added = layout.find((item) => item.i === 'quote');
    expect(added).toMatchObject({ x: 0, y: 25, w: 6, h: 3 });
    expect(widgetsOn(layout).has('quote')).toBe(true);
  });

  it('fills a gap left by a removed widget before going to the bottom', () => {
    const layout = addWidget(removeWidget(defaultLayout('lg'), 'streak'), 'quote', 'lg');
    // "Streak" was 6×4 at the top right; the 6×3 quote fits there.
    expect(layout.find((item) => item.i === 'quote')).toMatchObject({ x: 6, y: 0, w: 6, h: 3 });
  });

  it('on a narrow window every new widget goes under the others', () => {
    const layout = addWidget(defaultLayout('sm'), 'quote', 'sm');
    const added = layout.find((item) => item.i === 'quote');
    const bottom = Math.max(...defaultLayout('sm').map((item) => item.y + item.h));
    expect(added).toMatchObject({ x: 0, y: bottom });
  });

  it('does not add a widget twice', () => {
    const once = addWidget(defaultLayout('lg'), 'streak', 'lg');
    expect(once.filter((item) => item.i === 'streak')).toHaveLength(1);
  });

  it('removes a widget', () => {
    const layout = removeWidget(defaultLayout('lg'), 'streak');
    expect(widgetsOn(layout).has('streak')).toBe(false);
    expect(layout).toHaveLength(6);
  });

  it('saves one breakpoint without touching the other', () => {
    const saved = { sm: [{ i: 'streak', x: 0, y: 0, w: 2, h: 4 }] };
    const next = withBreakpointLayout(saved, 'lg', [{ i: 'quote', x: 0, y: 0, w: 6, h: 3 }]);
    expect(Object.keys(next).sort()).toEqual(['lg', 'sm']);
    expect(next.sm).toEqual(saved.sm);
  });
});

describe('buildUpcoming', () => {
  const today = '2026-11-09';
  const goals = [
    { id: 'g1', title: 'Learn Rust', targetDate: '2026-11-15', status: 'active' as const },
    { id: 'g2', title: 'Old', targetDate: '2026-11-12', status: 'completed' as const },
    { id: 'g3', title: 'Far', targetDate: '2027-03-01', status: 'active' as const },
  ];
  const milestones = [
    { id: 'm1', goalId: 'g1', title: 'Chapter 5', dueDate: '2026-11-15', status: 'open' as const },
    { id: 'm2', goalId: 'g1', title: 'Done one', dueDate: '2026-11-10', status: 'done' as const },
    {
      id: 'm3',
      goalId: 'g2',
      title: 'Of a completed goal',
      dueDate: '2026-11-11',
      status: 'open' as const,
    },
  ];
  const tasks = [
    { id: 't1', title: 'Pay rent', dueDate: '2026-11-10', goalId: null, status: 'todo' as const },
    { id: 't2', title: 'Overdue', dueDate: '2026-11-01', goalId: null, status: 'todo' as const },
    { id: 't3', title: 'Finished', dueDate: '2026-11-11', goalId: null, status: 'done' as const },
    {
      id: 't4',
      title: 'Report',
      dueDate: '2026-11-15',
      goalId: 'g1',
      status: 'in_progress' as const,
    },
    { id: 't5', title: 'Too far', dueDate: '2026-12-31', goalId: null, status: 'todo' as const },
  ];

  it('lists deadlines in the window, earliest first, goal before milestone before task', () => {
    const items = buildUpcoming({ tasks, goals, milestones }, today, 14);
    expect(items.map((item) => `${item.date} ${item.kind} ${item.title}`)).toEqual([
      '2026-11-10 task Pay rent',
      '2026-11-15 goal Learn Rust',
      '2026-11-15 milestone Chapter 5',
      '2026-11-15 task Report',
    ]);
    expect(items[3]?.goalTitle).toBe('Learn Rust');
  });

  it('respects the window length', () => {
    expect(buildUpcoming({ tasks, goals, milestones }, today, 3).map((i) => i.id)).toEqual(['t1']);
    // The last day of the window counts; "Too far" (t5) appears only with a long enough window.
    expect(buildUpcoming({ tasks, goals, milestones }, today, 6).map((i) => i.id)).toContain('t4');
    expect(buildUpcoming({ tasks, goals, milestones }, today, 30).map((i) => i.id)).not.toContain(
      't5',
    );
    expect(buildUpcoming({ tasks, goals, milestones }, today, 60).map((i) => i.id)).toContain('t5');
  });
});

describe('quotes', () => {
  it('parses one quote per line, trimmed, without blanks', () => {
    expect(parseQuotes('  one \n\n two\r\n   \nthree', 300, 100)).toEqual(['one', 'two', 'three']);
    expect(parseQuotes('abcdef', 3, 100)).toEqual(['abc']);
    expect(parseQuotes('a\nb\nc', 300, 2)).toEqual(['a', 'b']);
  });

  it('picks a stable index per slot and -1 for an empty list', () => {
    expect(quoteIndex(0, 5)).toBe(-1);
    expect(quoteIndex(7, 20_000)).toBe(quoteIndex(7, 20_000));
    const seen = new Set(Array.from({ length: 60 }, (_, slot) => quoteIndex(5, slot)));
    expect(seen.size).toBe(5);
    for (const index of seen) expect(index).toBeGreaterThanOrEqual(0);
  });

  it('derives the rotation slot', () => {
    const day = dailySlot('2026-11-09');
    expect(dailySlot('2026-11-10')).toBe(day + 1);
    expect(rotationSlot('daily', '2026-11-09', 15, 3)).toBe(day);
    expect(rotationSlot('hourly', '2026-11-09', 15, 3)).toBe(day * 24 + 15);
    expect(rotationSlot('every_open', '2026-11-09', 15, 3)).toBe(3);
  });
});
