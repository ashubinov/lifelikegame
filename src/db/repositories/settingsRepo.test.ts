import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '@/domain/settings/schema';
import { FakeClock } from '@tests/utils/FakeClock';
import { createTestDb, type TestDb } from '@tests/utils/sqlite';
import { createSettingsRepo, type SettingsRepo } from './settingsRepo';

let t: TestDb;
let clock: FakeClock;
let repo: SettingsRepo;

beforeEach(() => {
  t = createTestDb();
  clock = new FakeClock('2026-11-07T10:00:00.000Z');
  repo = createSettingsRepo(t.db, clock);
});

const stored = (key: string) =>
  t.raw.prepare('SELECT value, updated_at FROM settings WHERE key = ?').get(key) as
    { value: string; updated_at: string } | undefined;

describe('settingsRepo.load', () => {
  it('returns all defaults for an empty table', async () => {
    const { settings, invalidKeys, corruptKeys } = await repo.load();
    expect(settings).toEqual(defaultSettings());
    expect(invalidKeys).toEqual([]);
    expect(corruptKeys).toEqual([]);
  });

  it('ignores unknown stored keys', async () => {
    t.raw.prepare("INSERT INTO settings (key, value) VALUES ('legacy.thing', '42')").run();
    const { settings } = await repo.load();
    expect(settings).toEqual(defaultSettings());
  });

  it('falls back to the default for invalid values and reports the key', async () => {
    t.raw.prepare("INSERT INTO settings (key, value) VALUES ('general.language', '\"de\"')").run();
    const { settings, invalidKeys } = await repo.load();
    expect(settings['general.language']).toBe('ru');
    expect(invalidKeys).toEqual(['general.language']);
  });

  it('survives rows whose JSON text is corrupt, without hiding the others', async () => {
    t.raw.prepare("INSERT INTO settings (key, value) VALUES ('general.language', '{oops')").run();
    t.raw
      .prepare("INSERT INTO settings (key, value) VALUES ('general.week_start', '\"sunday\"')")
      .run();
    const { settings, corruptKeys } = await repo.load();
    expect(corruptKeys).toEqual(['general.language']);
    expect(settings['general.language']).toBe('ru');
    expect(settings['general.week_start']).toBe('sunday');
  });
});

describe('settingsRepo.set', () => {
  it('persists a value that survives a reload (new repo over the same DB)', async () => {
    await repo.set('appearance.theme_id', 'paper');
    await repo.set('xp.level_curve', { base: 120, exponent: 1.4 });

    const fresh = createSettingsRepo(t.db, new FakeClock());
    const { settings } = await fresh.load();
    expect(settings['appearance.theme_id']).toBe('paper');
    expect(settings['xp.level_curve']).toEqual({ base: 120, exponent: 1.4 });
  });

  it('stores JSON text and the clock time', async () => {
    await repo.set('general.day_start_hour', 5);
    expect(stored('general.day_start_hour')).toEqual({
      value: '5',
      updated_at: '2026-11-07T10:00:00.000Z',
    });
  });

  it('overwrites an existing value and bumps updated_at', async () => {
    await repo.set('general.day_start_hour', 5);
    clock.advanceMinutes(5);
    await repo.set('general.day_start_hour', 6);
    expect(stored('general.day_start_hour')).toEqual({
      value: '6',
      updated_at: '2026-11-07T10:05:00.000Z',
    });
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 1 });
  });

  it('rejects invalid values and writes nothing', async () => {
    // @ts-expect-error deliberately wrong
    await expect(repo.set('general.language', 'de')).rejects.toThrow(/general\.language/);
    await expect(repo.set('general.day_start_hour', 99)).rejects.toThrow();
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });
});

describe('settingsRepo.setMany', () => {
  it('writes every entry', async () => {
    await repo.setMany({ 'general.language': 'en', 'appearance.mode': 'light' });
    const { settings } = await repo.load();
    expect(settings['general.language']).toBe('en');
    expect(settings['appearance.mode']).toBe('light');
  });

  it('validates everything before writing anything', async () => {
    await expect(
      repo.setMany({ 'general.language': 'en', 'general.day_start_hour': 99 }),
    ).rejects.toThrow();
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });

  it('is atomic: a failure while writing rolls back the earlier entries', async () => {
    t.raw.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON settings
      WHEN NEW.key = 'appearance.mode' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    await expect(
      repo.setMany({ 'general.language': 'en', 'appearance.mode': 'light' }),
    ).rejects.toThrow(/disk full/);
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });

  it('does nothing for an empty patch', async () => {
    await repo.setMany({});
    expect(t.raw.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 });
  });
});

describe('settingsRepo.reset', () => {
  it('removes stored values so the defaults apply again', async () => {
    await repo.setMany({ 'general.language': 'en', 'appearance.mode': 'light' });
    await repo.reset('general.language');
    const { settings } = await repo.load();
    expect(settings['general.language']).toBe('ru');
    expect(settings['appearance.mode']).toBe('light');
  });

  it('is a no-op without keys', async () => {
    await repo.reset();
  });
});

describe('settings writes are single statements', () => {
  it('never open a transaction (nothing depends on the pool keeping a connection)', async () => {
    const statements: string[] = [];
    const spyDb = createTestDb({
      wrapDriver: (driver) => ({
        select: (sql, params) => driver.select(sql, params),
        execute: (sql, params) => {
          statements.push(sql.trim().split(/\s+/)[0] ?? '');
          return driver.execute(sql, params);
        },
      }),
    });
    const spied = createSettingsRepo(spyDb.db, clock);

    await spied.setMany({ 'appearance.theme_id': 'paper', 'appearance.mode': 'light' });
    await spied.set('general.day_start_hour', 6);
    await spied.reset('general.day_start_hour', 'appearance.mode');

    expect(statements).toEqual(['INSERT', 'INSERT', 'DELETE']);
    const rows = spyDb.raw.prepare('SELECT key FROM settings ORDER BY key').all();
    expect(rows).toEqual([{ key: 'appearance.theme_id' }]);
  });

  it('write several keys at once with one timestamp and replace existing values', async () => {
    await repo.set('appearance.theme_id', 'graphite');
    clock.advanceMinutes(5);
    await repo.setMany({ 'appearance.theme_id': 'paper', 'general.day_start_hour': 5 });
    expect(stored('appearance.theme_id')).toMatchObject({
      value: '"paper"',
      updated_at: '2026-11-07T10:05:00.000Z',
    });
    expect(stored('general.day_start_hour')).toMatchObject({
      value: '5',
      updated_at: '2026-11-07T10:05:00.000Z',
    });
  });
});
