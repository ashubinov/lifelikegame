import { describe, expect, it } from 'vitest';
import { makeTask } from '@tests/utils/factories';
import {
  defaultTaskFilter,
  foldText,
  isDefaultFilter,
  matchesText,
  savedViewSchema,
  sortTasks,
  taskFilterSchema,
} from './filter';
import {
  needsBreakdownHint,
  newTaskSchema,
  normalizeTags,
  sanitizeSchedule,
  subtaskProgress,
  taskPatchSchema,
} from './types';

describe('normalizeTags', () => {
  it('trims, strips leading #, drops empties and duplicates (case-insensitive)', () => {
    expect(normalizeTags(['#Чтение', ' чтение ', '', '  ', 'Work', 'work', '##x'])).toEqual([
      'Чтение',
      'Work',
      'x',
    ]);
  });

  it('collapses inner spaces and caps the length', () => {
    expect(normalizeTags(['a   b'])).toEqual(['a b']);
    expect(normalizeTags(['x'.repeat(80)])[0]).toHaveLength(50);
  });
});

describe('newTaskSchema', () => {
  it('requires a non-empty title and trims it', () => {
    expect(newTaskSchema.parse({ title: '  Hello  ' }).title).toBe('Hello');
    expect(() => newTaskSchema.parse({ title: '   ' })).toThrow();
    expect(() => newTaskSchema.parse({})).toThrow();
  });

  it('rejects unknown fields and bad values', () => {
    expect(() => newTaskSchema.parse({ title: 'x', bogus: 1 })).toThrow();
    expect(() => newTaskSchema.parse({ title: 'x', priority: 7 })).toThrow();
    expect(() => newTaskSchema.parse({ title: 'x', difficulty: 'huge' })).toThrow();
    expect(() => newTaskSchema.parse({ title: 'x', scheduledDate: '2026-02-30' })).toThrow();
    expect(() => newTaskSchema.parse({ title: 'x', scheduledTime: '25:00' })).toThrow();
    expect(() => newTaskSchema.parse({ title: 'x', estimateMinutes: 0 })).toThrow();
  });

  it('normalises tags on the way in', () => {
    expect(newTaskSchema.parse({ title: 'x', tags: ['#a', 'A', 'b'] }).tags).toEqual(['a', 'b']);
  });
});

describe('taskPatchSchema', () => {
  it('accepts any subset and allows clearing nullable fields', () => {
    expect(taskPatchSchema.parse({})).toEqual({});
    expect(taskPatchSchema.parse({ scheduledDate: null, dueDate: '2026-11-10' })).toEqual({
      scheduledDate: null,
      dueDate: '2026-11-10',
    });
  });

  it('does not let callers write completion fields directly', () => {
    expect(() => taskPatchSchema.parse({ completedAt: '2026-11-07T00:00:00.000Z' })).toThrow();
    expect(() => taskPatchSchema.parse({ rolloverCount: 3 })).toThrow();
  });
});

describe('sanitizeSchedule', () => {
  it('drops a time when the date is cleared', () => {
    expect(sanitizeSchedule({ scheduledDate: null, scheduledTime: '10:00' })).toEqual({
      scheduledDate: null,
      scheduledTime: null,
    });
    expect(sanitizeSchedule({ scheduledDate: '2026-11-07', scheduledTime: '10:00' })).toEqual({
      scheduledDate: '2026-11-07',
      scheduledTime: '10:00',
    });
  });
});

describe('subtaskProgress / breakdown hint', () => {
  it('counts done over non-cancelled subtasks', () => {
    expect(
      subtaskProgress([
        { status: 'done' },
        { status: 'todo' },
        { status: 'cancelled' },
        { status: 'done' },
      ]),
    ).toEqual({ done: 2, total: 3 });
    expect(subtaskProgress([])).toEqual({ done: 0, total: 0 });
  });

  it('suggests breaking a task up after three carry-overs', () => {
    expect(needsBreakdownHint(makeTask({ rolloverCount: 2 }))).toBe(false);
    expect(needsBreakdownHint(makeTask({ rolloverCount: 3 }))).toBe(true);
    expect(needsBreakdownHint(makeTask({ rolloverCount: 5, status: 'done' }))).toBe(false);
  });
});

describe('task filter', () => {
  it('defaults to open tasks with nothing else narrowed', () => {
    const filter = defaultTaskFilter();
    expect(filter.status).toBe('open');
    expect(isDefaultFilter(filter)).toBe(true);
    expect(isDefaultFilter({ ...filter, tag: 'x' })).toBe(false);
    expect(taskFilterSchema.parse(filter)).toEqual(filter);
  });

  it('validates saved views', () => {
    const view = {
      id: 'v1',
      name: 'Hard ones',
      filter: { ...defaultTaskFilter(), difficulty: 'hard' },
    };
    expect(savedViewSchema.parse(view)).toEqual(view);
    expect(() => savedViewSchema.parse({ ...view, name: '   ' })).toThrow();
    expect(() =>
      savedViewSchema.parse({ ...view, filter: { ...view.filter, status: 'nope' } }),
    ).toThrow();
  });

  it('reads saved views from before M2 (no goal filter) as "any goal"', () => {
    const { goalId: _omitted, ...oldFilter } = defaultTaskFilter();
    const parsed = savedViewSchema.parse({ id: 'v0', name: 'Old', filter: oldFilter });
    expect(parsed.filter.goalId).toBeNull();
    expect(isDefaultFilter(parsed.filter)).toBe(true);
    expect(isDefaultFilter({ ...parsed.filter, goalId: 'g1' })).toBe(false);
  });
});

describe('text search', () => {
  it('folds case and ё, and looks at tags too', () => {
    expect(foldText('  ЁЖик ')).toBe('ежик');
    expect(matchesText(makeTask({ title: 'Купить Ёлку' }), 'елку')).toBe(true);
    expect(matchesText(makeTask({ title: 'Купить ёлку' }), 'ЁЛКУ')).toBe(true);
    expect(matchesText(makeTask({ title: 'x', tags: ['Чтение'] }), 'чтен')).toBe(true);
    expect(matchesText(makeTask({ title: 'abc' }), 'zzz')).toBe(false);
    expect(matchesText(makeTask({ title: 'abc' }), '   ')).toBe(true);
  });
});

describe('sortTasks', () => {
  const a = makeTask({
    title: 'Банан',
    scheduledDate: '2026-11-10',
    difficulty: 'hard',
    createdAt: '2026-11-01T00:00:00.000Z',
  });
  const b = makeTask({
    title: 'арбуз',
    scheduledDate: null,
    difficulty: 'easy',
    createdAt: '2026-11-03T00:00:00.000Z',
  });
  const c = makeTask({
    title: 'Яблоко',
    scheduledDate: '2026-11-08',
    difficulty: 'epic',
    createdAt: '2026-11-02T00:00:00.000Z',
  });

  it('sorts titles with Russian collation, ignoring case', () => {
    expect(sortTasks([a, b, c], { key: 'title', direction: 'asc' }).map((t) => t.title)).toEqual([
      'арбуз',
      'Банан',
      'Яблоко',
    ]);
  });

  it('puts undated tasks last for both directions', () => {
    expect(
      sortTasks([a, b, c], { key: 'scheduled', direction: 'asc' }).map((t) => t.title),
    ).toEqual(['Яблоко', 'Банан', 'арбуз']);
    expect(
      sortTasks([a, b, c], { key: 'scheduled', direction: 'desc' }).map((t) => t.title),
    ).toEqual(['Банан', 'Яблоко', 'арбуз']);
  });

  it('sorts by difficulty rank and creation time, and does not mutate the input', () => {
    const input = [a, b, c];
    expect(
      sortTasks(input, { key: 'difficulty', direction: 'desc' }).map((t) => t.difficulty),
    ).toEqual(['epic', 'hard', 'easy']);
    expect(sortTasks(input, { key: 'created', direction: 'desc' }).map((t) => t.title)).toEqual([
      'арбуз',
      'Яблоко',
      'Банан',
    ]);
    expect(input).toEqual([a, b, c]);
  });
});
