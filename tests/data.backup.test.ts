/**
 * docs/build-release.md acceptance: "Backup → wipe → restore reproduces identical data
 * (integration test on the DB layer)" — through the JSON export, which is what the app can do
 * without the Rust side. The `.zip` path (VACUUM INTO + unpack) is covered by `cargo test`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildExportFile, parseExportFile, previewCounts } from '@/domain/data/exportFile';
import { listDataTables, ROWID_KEY } from '@/db/repositories/dataRepo';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

async function seedEverything(): Promise<void> {
  const goal = await h.goals.createGoal({ title: 'Выучить испанский', size: 'large' });
  await h.goals.createMilestone(goal.id, { title: 'A2' });
  const task = await h.service.createTask({ title: 'Урок 1', goalId: goal.id, difficulty: 'hard' });
  await h.service.createTask({ title: 'Подзадача', parentTaskId: task.id });
  await h.service.completeTask(task.id);
  const habit = await h.habits.createHabit({ title: 'Бег', startDate: '2026-11-01' });
  await h.habits.logHabit(habit.id, '2026-11-06');
  const tree = await h.skills.createTree({ name: 'Rust' });
  await h.skills.createSkill(tree.id, { name: 'Ownership' });
  await h.repos.settings.setMany({ 'appearance.theme_id': 'paper', 'general.language': 'en' });
  // A note with its full-text row (rowid-linked, the reason the dump keeps rowids).
  h.t.raw
    .prepare(
      `INSERT INTO notes (id, path, title, kind, created_at, updated_at)
       VALUES ('n1', 'Notes/a.md', 'A', 'note', '2026-11-07T00:00:00Z', '2026-11-07T00:00:00Z')`,
    )
    .run();
  h.t.raw
    .prepare(
      `INSERT INTO notes_fts (rowid, path, title, body)
       SELECT rowid, path, title, 'привет мир' FROM notes WHERE id = 'n1'`,
    )
    .run();
}

describe('JSON export / import', () => {
  it('lists data tables without sqlx bookkeeping or FTS shadow tables', async () => {
    const tables = await listDataTables(h.repos.db);
    expect(tables).toContain('tasks');
    expect(tables).toContain('notes_fts');
    expect(tables.some((name) => name.startsWith('notes_fts_'))).toBe(false);
    expect(tables.some((name) => name.startsWith('sqlite_') || name.startsWith('_sqlx'))).toBe(
      false,
    );
  });

  it('export → wipe → import reproduces identical rows, rowids and search', async () => {
    await seedEverything();
    const before = await h.repos.data.dump();
    const file = buildExportFile({
      appVersion: '0.1.0',
      schemaVersion: 7,
      exportedAt: '2026-11-07T12:00:00.000Z',
      tables: before,
    });
    const text = JSON.stringify(file);

    await h.repos.data.replaceAll({});
    const wiped = await h.repos.data.dump();
    expect(Object.values(wiped).every((rows) => rows.length === 0)).toBe(true);

    const parsed = parseExportFile(text, 7);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    await h.repos.data.replaceAll(parsed.file.tables);

    expect(await h.repos.data.dump()).toEqual(before);
    expect(before.notes?.[0]?.[ROWID_KEY]).toBeDefined();
    const hits = h.t.raw
      .prepare(
        "SELECT n.id FROM notes_fts JOIN notes n ON n.rowid = notes_fts.rowid WHERE notes_fts MATCH 'мир'",
      )
      .all();
    expect(hits).toEqual([{ id: 'n1' }]);
    expect(await h.repos.xp.totalProfileXp()).toBeGreaterThan(0);
  });

  it('a failing import changes nothing', async () => {
    await seedEverything();
    const before = await h.repos.data.dump();
    const broken = { ...before, tasks: [{ id: 'x', title: null }] };
    await expect(h.repos.data.replaceAll(broken)).rejects.toThrow();
    expect(await h.repos.data.dump()).toEqual(before);
  });

  it('drops columns and tables this version does not know', async () => {
    await seedEverything();
    const before = await h.repos.data.dump();
    const extended = {
      ...before,
      future_table: [{ id: 'z' }],
      tasks: (before.tasks ?? []).map((row) => ({ ...row, future_column: 1 })),
    };
    await h.repos.data.replaceAll(extended);
    expect(await h.repos.data.dump()).toEqual(before);
  });

  it('validates the file and refuses a newer schema', () => {
    expect(parseExportFile('not json', 7)).toEqual({ ok: false, reason: 'not_json' });
    expect(parseExportFile('{"format":"other"}', 7)).toEqual({
      ok: false,
      reason: 'not_an_export',
    });
    const newer = buildExportFile({
      appVersion: '9.0.0',
      schemaVersion: 12,
      exportedAt: '2027-01-01T00:00:00Z',
      tables: {},
    });
    expect(parseExportFile(JSON.stringify(newer), 7)).toEqual({
      ok: false,
      reason: 'newer_schema',
    });
  });

  it('counts rows for the preview', () => {
    expect(previewCounts({ tasks: [{}, {}], goals: [{}] })).toMatchObject({
      tasks: 2,
      goals: 1,
      habits: 0,
    });
    expect(previewCounts([['xp_events', 5]])).toMatchObject({ xp_events: 5, tasks: 0 });
  });
});

describe('trash', () => {
  it('lists deleted items without the children of a deleted parent', async () => {
    const goal = await h.goals.createGoal({ title: 'Цель' });
    const milestone = await h.goals.createMilestone(goal.id, { title: 'Этап' });
    await h.goals.deleteMilestone(milestone.id);
    const task = await h.service.createTask({ title: 'Задача' });
    await h.service.deleteTask(task.id);
    const tree = await h.skills.createTree({ name: 'Дерево' });
    const skill = await h.skills.createSkill(tree.id, { name: 'Навык' });
    await h.skills.deleteSkill(skill.id);
    await h.skills.deleteTree(tree.id);

    const items = await h.repos.data.listTrash();
    expect(items.map((item) => [item.type, item.title]).sort()).toEqual(
      [
        ['milestone', 'Этап'],
        ['skill_tree', 'Дерево'],
        ['task', 'Задача'],
      ].sort(),
    );
    expect(items.find((item) => item.type === 'milestone')?.parentTitle).toBe('Цель');
  });

  it('restores and purges for good (cascading to children, keeping the XP ledger)', async () => {
    const task = await h.service.createTask({ title: 'Родитель', difficulty: 'medium' });
    await h.service.createTask({ title: 'Ребёнок', parentTaskId: task.id });
    await h.service.completeTask(task.id);
    const xp = await h.repos.xp.totalProfileXp();
    await h.service.deleteTask(task.id);

    expect(await h.repos.data.restore('task', task.id)).toBe(true);
    expect((await h.repos.tasks.get(task.id))?.deletedAt).toBeNull();
    expect(await h.repos.data.restore('task', task.id)).toBe(false);

    await h.service.deleteTask(task.id);
    expect(await h.repos.data.purge('task', task.id)).toBe(true);
    expect(await h.repos.tasks.get(task.id)).toBeUndefined();
    expect(h.t.raw.prepare('SELECT COUNT(*) AS n FROM tasks').get()).toEqual({ n: 0 });
    expect(await h.repos.xp.totalProfileXp()).toBe(xp);
    expect(await h.repos.data.listTrash()).toEqual([]);
  });

  it('auto-purges only what is older than the limit', async () => {
    const old = await h.service.createTask({ title: 'Старая' });
    await h.service.deleteTask(old.id);
    h.clock.advanceMs(40 * 86_400_000);
    const fresh = await h.service.createTask({ title: 'Новая' });
    await h.service.deleteTask(fresh.id);

    expect(await h.repos.data.purgeOlderThan(30)).toBe(1);
    expect((await h.repos.data.listTrash()).map((item) => item.title)).toEqual(['Новая']);
  });

  it('never lists built-in achievements', async () => {
    h.t.raw
      .prepare(
        `INSERT INTO achievements (id, title, source, deleted_at)
         VALUES ('b1', 'Builtin', 'builtin', '2026-11-01T00:00:00Z')`,
      )
      .run();
    expect(await h.repos.data.listTrash()).toEqual([]);
  });
});
