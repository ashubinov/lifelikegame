import { beforeEach, describe, expect, it } from 'vitest';
import { defaultTaskFilter } from '@/domain/tasks/filter';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { createTasksRepo, type TasksRepo } from './tasksRepo';

let t: TestDb;
let clock: FakeClock;
let repo: TasksRepo;

beforeEach(() => {
  t = createTestDb();
  clock = new FakeClock('2026-11-07T10:00:00.000Z');
  repo = createTasksRepo(t.db, clock);
});

describe('insert / get', () => {
  it('stores defaults and reads the task back', async () => {
    const id = await repo.insert({ title: 'Buy milk', sortOrder: 1 });
    const task = await repo.get(id);
    expect(task).toMatchObject({
      id,
      title: 'Buy milk',
      status: 'todo',
      priority: 1,
      difficulty: 'easy',
      rolloverCount: 0,
      source: 'user',
      parentTaskId: null,
      deletedAt: null,
      tags: [],
      createdAt: '2026-11-07T10:00:00.000Z',
    });
  });

  it('returns undefined for an unknown id', async () => {
    expect(await repo.get('nope')).toBeUndefined();
  });

  it('keeps every provided field', async () => {
    const id = await repo.insert({
      title: 'Report',
      description: 'details',
      difficulty: 'hard',
      priority: 3,
      xpOverride: 99,
      estimateMinutes: 90,
      scheduledDate: '2026-11-08',
      scheduledTime: '14:30',
      durationMinutes: 60,
      dueDate: '2026-11-10',
      source: 'ai',
      sortOrder: 5,
    });
    expect(await repo.get(id)).toMatchObject({
      description: 'details',
      difficulty: 'hard',
      priority: 3,
      xpOverride: 99,
      estimateMinutes: 90,
      scheduledDate: '2026-11-08',
      scheduledTime: '14:30',
      durationMinutes: 60,
      dueDate: '2026-11-10',
      source: 'ai',
      sortOrder: 5,
    });
  });
});

describe('update', () => {
  it('writes only the given fields and bumps updated_at', async () => {
    const id = await repo.insert({ title: 'A', sortOrder: 1, difficulty: 'medium' });
    clock.advanceMinutes(5);
    await repo.update(id, { title: 'B', scheduledDate: '2026-11-09' });
    const task = await repo.get(id);
    expect(task).toMatchObject({ title: 'B', scheduledDate: '2026-11-09', difficulty: 'medium' });
    expect(task?.updatedAt).toBe('2026-11-07T10:05:00.000Z');
  });

  it('can set a nullable field back to null', async () => {
    const id = await repo.insert({ title: 'A', sortOrder: 1, scheduledDate: '2026-11-09' });
    await repo.update(id, { scheduledDate: null });
    expect((await repo.get(id))?.scheduledDate).toBeNull();
  });

  it('ignores an empty patch', async () => {
    const id = await repo.insert({ title: 'A', sortOrder: 1 });
    await repo.update(id, {});
    expect((await repo.get(id))?.updatedAt).toBe('2026-11-07T10:00:00.000Z');
  });
});

describe('soft delete', () => {
  it('hides the task from lists but keeps the row, and restore brings it back', async () => {
    const id = await repo.insert({ title: 'A', sortOrder: 1 });
    await repo.softDelete(id);
    expect(await repo.listOpenTopLevel()).toEqual([]);
    expect((await repo.get(id))?.deletedAt).not.toBeNull();
    await repo.restore(id);
    expect((await repo.listOpenTopLevel()).map((task) => task.id)).toEqual([id]);
  });
});

describe('tags', () => {
  it('creates tags once and links them to the task', async () => {
    const a = await repo.insert({ title: 'A', sortOrder: 1 });
    const b = await repo.insert({ title: 'B', sortOrder: 2 });
    await repo.setTags(a, ['чтение', 'work']);
    await repo.setTags(b, ['Work']); // same tag, different case
    expect((await repo.get(a))?.tags).toEqual(['work', 'чтение']);
    expect((await repo.get(b))?.tags).toEqual(['work']);
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM tags').get()).toEqual({ n: 2 });
  });

  it('matches Cyrillic tags case-insensitively (SQLite NOCASE is ASCII-only)', async () => {
    const a = await repo.insert({ title: 'A', sortOrder: 1 });
    const b = await repo.insert({ title: 'B', sortOrder: 2 });
    await repo.setTags(a, ['Чтение']);
    await repo.setTags(b, ['чтение']);
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM tags').get()).toEqual({ n: 1 });
  });

  it('replaces the previous set and can clear it', async () => {
    const a = await repo.insert({ title: 'A', sortOrder: 1 });
    await repo.setTags(a, ['x', 'y']);
    await repo.setTags(a, ['y']);
    expect((await repo.get(a))?.tags).toEqual(['y']);
    await repo.setTags(a, []);
    expect((await repo.get(a))?.tags).toEqual([]);
  });

  it('lists only tags used by live tasks', async () => {
    const a = await repo.insert({ title: 'A', sortOrder: 1 });
    const b = await repo.insert({ title: 'B', sortOrder: 2 });
    await repo.setTags(a, ['keep']);
    await repo.setTags(b, ['gone']);
    await repo.softDelete(b);
    expect(await repo.listUsedTags()).toEqual(['keep']);
  });
});

describe('lists', () => {
  it('open list: only open top-level tasks, in manual order, with their subtasks', async () => {
    const second = await repo.insert({ title: 'second', sortOrder: 2 });
    const first = await repo.insert({ title: 'first', sortOrder: 1 });
    await repo.insert({ title: 'done', sortOrder: 3, status: 'done' });
    await repo.insert({ title: 'cancelled', sortOrder: 4, status: 'cancelled' });
    const sub1 = await repo.insert({ title: 's1', parentTaskId: first, sortOrder: 2 });
    const sub0 = await repo.insert({ title: 's0', parentTaskId: first, sortOrder: 1 });

    const list = await repo.listOpenTopLevel();
    expect(list.map((task) => task.id)).toEqual([first, second]);
    expect(list[0]?.children.map((child) => child.id)).toEqual([sub0, sub1]);
    expect(list[1]?.children).toEqual([]);
  });

  it('hides the children of a deleted parent (soft deletes do not cascade)', async () => {
    const parent = await repo.insert({ title: 'p', sortOrder: 1 });
    await repo.insert({ title: 'c', parentTaskId: parent, sortOrder: 1 });
    await repo.softDelete(parent);
    expect(await repo.listOpenTopLevel()).toEqual([]);
  });

  it('completed-on lists top-level tasks finished on that logical date', async () => {
    const a = await repo.insert({ title: 'a', sortOrder: 1 });
    const b = await repo.insert({ title: 'b', sortOrder: 2 });
    await repo.insert({ title: 'other day', sortOrder: 3 });
    await repo.update(a, {
      status: 'done',
      completedAt: '2026-11-07T08:00:00.000Z',
      completedDate: '2026-11-07',
    });
    await repo.update(b, {
      status: 'done',
      completedAt: '2026-11-07T09:00:00.000Z',
      completedDate: '2026-11-07',
    });
    const done = await repo.listCompletedOn('2026-11-07');
    expect(done.map((task) => task.id)).toEqual([b, a]); // newest first
    expect(await repo.listCompletedOn('2026-11-06')).toEqual([]);
  });
});

describe('search (All tasks)', () => {
  beforeEach(async () => {
    const a = await repo.insert({
      title: 'a',
      sortOrder: 1,
      difficulty: 'hard',
      scheduledDate: '2026-11-08',
    });
    await repo.insert({
      title: 'b',
      sortOrder: 2,
      difficulty: 'easy',
      scheduledDate: '2026-11-12',
      source: 'ai',
    });
    await repo.insert({ title: 'c', sortOrder: 3, status: 'done' });
    await repo.insert({ title: 'd', sortOrder: 4, status: 'cancelled' });
    await repo.setTags(a, ['focus']);
  });

  const titles = async (patch: Partial<ReturnType<typeof defaultTaskFilter>>): Promise<string[]> =>
    (await repo.search({ ...defaultTaskFilter(), ...patch })).map((task) => task.title).sort();

  it('filters by status', async () => {
    expect(await titles({})).toEqual(['a', 'b']);
    expect(await titles({ status: 'done' })).toEqual(['c']);
    expect(await titles({ status: 'cancelled' })).toEqual(['d']);
    expect(await titles({ status: 'all' })).toEqual(['a', 'b', 'c', 'd']);
  });

  it('filters by difficulty, source, tag and date range', async () => {
    expect(await titles({ difficulty: 'hard' })).toEqual(['a']);
    expect(await titles({ source: 'ai' })).toEqual(['b']);
    expect(await titles({ tag: 'focus' })).toEqual(['a']);
    expect(await titles({ dateFrom: '2026-11-10' })).toEqual(['b']);
    expect(await titles({ dateTo: '2026-11-09' })).toEqual(['a']);
    expect(await titles({ dateFrom: '2026-11-08', dateTo: '2026-11-12' })).toEqual(['a', 'b']);
  });

  it('combines filters with AND', async () => {
    expect(await titles({ difficulty: 'hard', source: 'ai' })).toEqual([]);
  });

  it('filters by goal, or by "no goal"', async () => {
    t.raw.prepare("INSERT INTO goals (id, title) VALUES ('g1', 'Goal')").run();
    t.raw.prepare("UPDATE tasks SET goal_id = 'g1' WHERE title = 'b'").run();
    expect(await titles({ goalId: 'g1' })).toEqual(['b']);
    expect(await titles({ goalId: 'none' })).toEqual(['a']);
    expect(await titles({ goalId: 'none', status: 'all' })).toEqual(['a', 'c', 'd']);
  });
});

describe('counting helpers', () => {
  it('maxSortOrder is null for an empty table', async () => {
    expect(await repo.maxSortOrder()).toBeNull();
    await repo.insert({ title: 'a', sortOrder: 7 });
    expect(await repo.maxSortOrder()).toBe(7);
  });

  it('countCompletedOn counts the same difficulty on that date, excluding one task', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const id = await repo.insert({ title: `t${i}`, sortOrder: i, difficulty: 'easy' });
      await repo.update(id, {
        status: 'done',
        completedAt: '2026-11-07T08:00:00.000Z',
        completedDate: '2026-11-07',
      });
      ids.push(id);
    }
    const hard = await repo.insert({ title: 'h', sortOrder: 9, difficulty: 'hard' });
    await repo.update(hard, {
      status: 'done',
      completedDate: '2026-11-07',
      completedAt: '2026-11-07T08:00:00.000Z',
    });

    expect(await repo.countCompletedOn('2026-11-07', 'easy', 'none')).toBe(3);
    expect(await repo.countCompletedOn('2026-11-07', 'easy', ids[0] ?? '')).toBe(2);
    expect(await repo.countCompletedOn('2026-11-06', 'easy', 'none')).toBe(0);
  });

  it('completedCountsByDate groups finished, undeleted tasks (subtasks included)', async () => {
    const mk = async (date: string, extra: { parent?: string } = {}) => {
      const id = await repo.insert({
        title: 'x',
        sortOrder: 1,
        parentTaskId: extra.parent ?? null,
      });
      await repo.update(id, {
        status: 'done',
        completedAt: `${date}T08:00:00.000Z`,
        completedDate: date,
      });
      return id;
    };
    const parent = await mk('2026-11-05');
    await mk('2026-11-06', { parent });
    await mk('2026-11-06');
    const deleted = await mk('2026-11-06');
    await repo.softDelete(deleted);
    const counts = await repo.completedCountsByDate();
    expect(counts.get('2026-11-05')).toBe(1);
    expect(counts.get('2026-11-06')).toBe(2);
  });
});

describe('rollover helpers', () => {
  it('lists rollable tasks and applies moves', async () => {
    const late = await repo.insert({ title: 'late', sortOrder: 1, scheduledDate: '2026-11-05' });
    await repo.insert({ title: 'future', sortOrder: 2, scheduledDate: '2026-11-09' });
    await repo.insert({ title: 'undated', sortOrder: 3 });
    await repo.insert({ title: 'done', sortOrder: 4, scheduledDate: '2026-11-05', status: 'done' });

    const rollable = await repo.listRollable('2026-11-06');
    expect(rollable.map((task) => task.id)).toEqual([late]);

    await repo.applyRollover([{ taskId: late, to: '2026-11-07', rolloverCount: 1 }]);
    expect(await repo.get(late)).toMatchObject({ scheduledDate: '2026-11-07', rolloverCount: 1 });
  });
});

describe('performance (docs/features/today-and-tasks.md: Today with 500 tasks)', () => {
  it('loads the Today data for 500 tasks quickly', async () => {
    await t.db.transaction(async (tx) => {
      const bulk = createTasksRepo(tx, clock);
      for (let i = 0; i < 500; i += 1) {
        const id = await bulk.insert({
          title: `Task ${i}`,
          sortOrder: i,
          scheduledDate: i % 3 === 0 ? '2026-11-07' : '2026-11-1' + String(i % 9),
          difficulty: 'medium',
        });
        if (i % 5 === 0) await bulk.setTags(id, ['tag' + String(i % 7)]);
        if (i % 10 === 0) await bulk.insert({ title: 'sub', parentTaskId: id, sortOrder: 1 });
      }
    });
    const started = performance.now();
    const open = await repo.listOpenTopLevel();
    const done = await repo.listCompletedOn('2026-11-07');
    const elapsed = performance.now() - started;
    expect(open).toHaveLength(500);
    expect(done).toEqual([]);
    // The budget for the whole screen is 300 ms; the data layer must use a small part of it.
    expect(elapsed).toBeLessThan(150);
  });
});
