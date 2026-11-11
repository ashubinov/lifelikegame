import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { createThemesRepo, type ThemesRepo } from './themesRepo';

let t: TestDb;
let repo: ThemesRepo;

beforeEach(() => {
  t = createTestDb();
  repo = createThemesRepo(t.db, new FakeClock('2026-11-11T10:00:00.000Z'));
});

describe('themesRepo', () => {
  it('saves, updates, lists and deletes user themes', async () => {
    await repo.save({ id: 'user-1', name: 'Моя', mode: 'dark', tokens: { accent: '#FF8800' } });
    expect(await repo.list()).toMatchObject([
      { id: 'user-1', name: 'Моя', mode: 'dark', tokens: { accent: '#FF8800' } },
    ]);
    const raw = t.raw.prepare('SELECT tokens FROM themes WHERE id = ?').get('user-1') as {
      tokens: string;
    };
    expect(JSON.parse(raw.tokens)).toEqual({ mode: 'dark', values: { accent: '#FF8800' } });

    await repo.save({ id: 'user-1', name: 'Светлая', mode: 'light', tokens: {} });
    expect(await repo.get('user-1')).toMatchObject({ name: 'Светлая', mode: 'light', tokens: {} });

    await repo.delete('user-1');
    expect(await repo.list()).toEqual([]);
  });

  it('refuses unsafe token values and skips corrupt rows', async () => {
    await expect(
      repo.save({ id: 'user-x', name: 'x', mode: 'dark', tokens: { bg: 'red; }' } }),
    ).rejects.toThrow();
    t.raw.prepare("INSERT INTO themes (id, name, tokens) VALUES ('bad', 'Bad', 'not json')").run();
    t.raw
      .prepare(
        `INSERT INTO themes (id, name, tokens) VALUES ('evil', 'Evil', '{"mode":"dark","values":{"bg":"url(x)"}}')`,
      )
      .run();
    expect(await repo.list()).toEqual([]);
  });
});
