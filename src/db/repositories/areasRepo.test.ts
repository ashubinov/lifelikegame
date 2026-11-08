import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAreasRepo, type AreasRepo } from './areasRepo';
import { createGoalsRepo, type GoalsRepo } from './goalsRepo';

let t: TestDb;
let areas: AreasRepo;
let goals: GoalsRepo;

beforeEach(() => {
  t = createTestDb();
  const clock = new FakeClock('2026-11-07T10:00:00.000Z');
  areas = createAreasRepo(t.db, clock);
  goals = createGoalsRepo(t.db, clock);
});

describe('areas', () => {
  it('starts with the six seeded areas in order', async () => {
    const list = await areas.list();
    expect(list.map((area) => area.name)).toEqual([
      'Здоровье',
      'Карьера',
      'Обучение',
      'Финансы',
      'Отношения',
      'Разум/Хобби',
    ]);
    expect(await areas.maxSortOrder()).toBe(6);
  });

  it('adds, edits and finds an area', async () => {
    const id = await areas.insert({
      name: 'Путешествия',
      color: '#6b8afd',
      icon: 'plane',
      sortOrder: 7,
    });
    expect(await areas.get(id)).toMatchObject({ name: 'Путешествия', icon: 'plane', sortOrder: 7 });
    await areas.update(id, { name: 'Поездки', color: null });
    expect(await areas.get(id)).toMatchObject({ name: 'Поездки', color: null, icon: 'plane' });
    await areas.update(id, {});
    expect(await areas.get('nope')).toBeUndefined();
  });

  it('hides archived areas from the list', async () => {
    const id = await areas.insert({ name: 'Old', sortOrder: 9 });
    t.raw.prepare("UPDATE areas SET archived_at = '2026-11-07T00:00:00.000Z' WHERE id = ?").run(id);
    expect((await areas.list()).map((area) => area.id)).not.toContain(id);
  });

  it('keeps the goals of a deleted area, without an area, and can re-link them', async () => {
    const [health] = await areas.list();
    const area = health?.id ?? '';
    const g1 = await goals.insert({ title: 'Run', areaId: area, sortOrder: 1 });
    const g2 = await goals.insert({ title: 'Sleep', areaId: area, sortOrder: 2 });
    await goals.insert({ title: 'Other', sortOrder: 3 });

    expect((await areas.goalIds(area)).sort()).toEqual([g1, g2].sort());
    await areas.delete(area);
    expect(await areas.get(area)).toBeUndefined();
    expect((await goals.get(g1))?.areaId).toBeNull();

    // Undo: the area comes back with its id and the goals are re-linked.
    await areas.insert({ id: area, name: 'Здоровье', sortOrder: 1, createdAt: health?.createdAt });
    await areas.setGoalsArea([g1, g2], area);
    expect((await goals.get(g2))?.areaId).toBe(area);
    expect((await areas.get(area))?.createdAt).toBe(health?.createdAt);
  });
});
