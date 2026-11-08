import { makeGoal } from '@tests/utils/factories';
import { describe, expect, it } from 'vitest';
import { activeMention, goalSlug, matchGoals, normalizeName, resolveGoal } from './match';
import { readRetrospective, upsertRetrospective } from './retrospective';
import { ancestorsOf, canSetParent, descendantIds, flattenTree, rootGoals } from './tree';
import { hasValidDates, newGoalSchema, goalPatchSchema, isOpenGoal } from './types';

describe('goal tree', () => {
  const root = makeGoal({ id: 'root', sortOrder: 1 });
  const kidB = makeGoal({ id: 'b', parentGoalId: 'root', sortOrder: 2 });
  const kidA = makeGoal({ id: 'a', parentGoalId: 'root', sortOrder: 1 });
  const grandchild = makeGoal({ id: 'g', parentGoalId: 'a', sortOrder: 1 });
  const other = makeGoal({ id: 'other', sortOrder: 2 });
  const all = [other, grandchild, kidB, root, kidA];

  it('finds roots in manual order', () => {
    expect(rootGoals(all).map((g) => g.id)).toEqual(['root', 'other']);
  });

  it('treats a goal whose parent is not in the list as a root', () => {
    expect(rootGoals([kidA, other]).map((g) => g.id)).toEqual(['a', 'other']);
  });

  it('lists descendants at any depth', () => {
    expect([...descendantIds(all, 'root')].sort()).toEqual(['a', 'b', 'g']);
    expect(descendantIds(all, 'g').size).toBe(0);
  });

  it('refuses a parent that is the goal itself or one of its descendants', () => {
    expect(canSetParent(all, 'root', null)).toBe(true);
    expect(canSetParent(all, 'root', 'root')).toBe(false);
    expect(canSetParent(all, 'root', 'g')).toBe(false);
    expect(canSetParent(all, 'g', 'other')).toBe(true);
    expect(canSetParent(all, 'other', 'g')).toBe(true);
  });

  it('flattens depth-first with depth, children in manual order', () => {
    expect(flattenTree(all).map((entry) => [entry.item.id, entry.depth])).toEqual([
      ['root', 0],
      ['a', 1],
      ['g', 2],
      ['b', 1],
      ['other', 0],
    ]);
  });

  it('lists ancestors from the top down', () => {
    expect(ancestorsOf(all, 'g').map((g) => g.id)).toEqual(['root', 'a']);
    expect(ancestorsOf(all, 'root')).toEqual([]);
  });

  it('cannot loop on a cycle', () => {
    const a = makeGoal({ id: 'x', parentGoalId: 'y' });
    const b = makeGoal({ id: 'y', parentGoalId: 'x' });
    expect(flattenTree([a, b])).toEqual([]);
    expect(ancestorsOf([a, b], 'x').length).toBeLessThanOrEqual(2);
  });
});

describe('goal matching for @goal', () => {
  const goals = [
    { title: 'Выучить английский до B2' },
    { title: 'Rust Book' },
    { title: 'Пробежать полумарафон' },
    { title: 'Ёлка к Новому году' },
  ];

  it('normalises case, ё/е and hyphens', () => {
    expect(normalizeName('  Выучить-Английский__B2 ')).toBe('выучить английский b2');
    expect(normalizeName('Ёж')).toBe('еж');
  });

  it('builds a one-word slug from a title', () => {
    expect(goalSlug('Выучить английский до B2')).toBe('Выучить-английский-до-B2');
    expect(goalSlug('Rust (Book)!')).toBe('Rust-Book');
  });

  it('ranks exact > prefix > word prefix > substring', () => {
    const ranked = matchGoals('rust', goals).map((m) => m.goal.title);
    expect(ranked[0]).toBe('Rust Book');
    expect(matchGoals('англ', goals)[0]?.goal.title).toBe('Выучить английский до B2');
    expect(matchGoals('марафон', goals)[0]?.goal.title).toBe('Пробежать полумарафон');
  });

  it('matches across a hyphenated slug and ignores ё', () => {
    expect(resolveGoal('выучить-англ', goals)?.title).toBe('Выучить английский до B2');
    expect(resolveGoal('елка', goals)?.title).toBe('Ёлка к Новому году');
  });

  it('returns nothing for an unknown name, and everything for an empty query', () => {
    expect(resolveGoal('zzz', goals)).toBeUndefined();
    expect(matchGoals('', goals)).toHaveLength(4);
    expect(matchGoals('', goals, 2)).toHaveLength(2);
  });
});

describe('the @mention under the caret', () => {
  it('finds the @word the caret is in or touching', () => {
    const text = 'Купить книгу @Rust завтра';
    expect(activeMention(text, 18)).toEqual({ start: 13, end: 18, query: 'Rust' }); // right after
    expect(activeMention(text, 15)).toEqual({ start: 13, end: 18, query: 'Rust' }); // inside
    expect(activeMention(text, 13)).toEqual({ start: 13, end: 18, query: 'Rust' }); // before the @
  });

  it('ignores ordinary words, whitespace and the caret at the start', () => {
    expect(activeMention('Купить книгу', 6)).toBeNull();
    expect(activeMention('a  @b', 2)).toBeNull(); // between two spaces
    expect(activeMention('', 0)).toBeNull();
    expect(activeMention('x', 99)).toBeNull();
  });

  it('treats a lone @ as an empty query', () => {
    expect(activeMention('Написать @', 10)).toEqual({ start: 9, end: 10, query: '' });
  });
});

describe('retrospective in the description', () => {
  const heading = 'Ретроспектива';

  it('appends a section to a description', () => {
    expect(upsertRetrospective('Цель про английский', 'Получилось!', heading)).toBe(
      'Цель про английский\n\n## Ретроспектива\n\nПолучилось!',
    );
  });

  it('creates the description when there was none', () => {
    expect(upsertRetrospective(null, 'Готово', heading)).toBe('## Ретроспектива\n\nГотово');
  });

  it('replaces an earlier retrospective and keeps what follows it', () => {
    const before = 'Описание\n\n## Ретроспектива\n\nстарое\n\n## Ссылки\n\nhttps://x.y';
    expect(upsertRetrospective(before, 'новое', heading)).toBe(
      'Описание\n\n## Ретроспектива\n\nновое\n\n## Ссылки\n\nhttps://x.y',
    );
  });

  it('leaves the description alone for an empty text', () => {
    expect(upsertRetrospective('x', '   ', heading)).toBe('x');
    expect(upsertRetrospective(null, '', heading)).toBeNull();
  });

  it('reads the section back', () => {
    const text = upsertRetrospective('Описание', 'Что получилось', heading);
    expect(readRetrospective(text, heading)).toBe('Что получилось');
    expect(readRetrospective('Описание', heading)).toBe('');
    expect(readRetrospective(null, heading)).toBe('');
  });
});

describe('goal validation', () => {
  it('requires a title and trims it', () => {
    expect(() => newGoalSchema.parse({})).toThrow();
    expect(() => newGoalSchema.parse({ title: '   ' })).toThrow();
    expect(newGoalSchema.parse({ title: '  B2  ' }).title).toBe('B2');
  });

  it('rejects unknown fields and bad values', () => {
    expect(() => newGoalSchema.parse({ title: 'x', status: 'completed' })).toThrow();
    expect(() => goalPatchSchema.parse({ status: 'completed' })).toThrow();
    expect(() => goalPatchSchema.parse({ manualProgress: 1.5 })).toThrow();
    expect(() => goalPatchSchema.parse({ targetDate: '2026-02-30' })).toThrow();
    expect(() => goalPatchSchema.parse({ color: 'red' })).toThrow();
    expect(() => goalPatchSchema.parse({ metricStart: Number.NaN })).toThrow();
  });

  it('turns blank free text into null', () => {
    expect(goalPatchSchema.parse({ why: '   ', description: '' })).toEqual({
      why: null,
      description: null,
    });
  });

  it('knows valid date ranges and open statuses', () => {
    expect(hasValidDates('2026-01-01', '2026-01-01')).toBe(true);
    expect(hasValidDates('2026-01-02', '2026-01-01')).toBe(false);
    expect(hasValidDates(null, '2026-01-01')).toBe(true);
    expect(isOpenGoal({ status: 'paused' })).toBe(true);
    expect(isOpenGoal({ status: 'completed' })).toBe(false);
  });
});
