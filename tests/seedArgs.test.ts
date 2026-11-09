import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSeedArgs, type SeedEnv } from '../scripts/lib/seedArgs';

const env: SeedEnv = {
  appData: 'C:\\Users\\me\\AppData\\Roaming',
  timeZone: 'Europe/Moscow',
  cwd: 'D:\\schedule',
};
const parse = (...argv: string[]) => parseSeedArgs(argv, env);

describe('seed:demo arguments', () => {
  it('writes into the repository by default', () => {
    expect(parse()).toMatchObject({
      out: resolve('D:\\schedule', 'demo', 'lifelikegame-demo.db'),
      days: 730,
      install: null,
      force: false,
      timeZone: 'Europe/Moscow',
    });
  });

  it('--install alone puts demo.db into the app data folder', () => {
    const args = parse('--install');
    expect(args.install).toBe('demo.db');
    expect(args.out).toBe(join(env.appData ?? '', 'com.lifelikegame.app', 'demo.db'));
  });

  it('--install works before other flags (the case that must not be mistaken for a file name)', () => {
    const args = parse('--install', '--force', '--days', '365');
    expect(args).toMatchObject({ install: 'demo.db', force: true, days: 365 });
  });

  it('--install takes an optional file name', () => {
    expect(parse('--install', 'my-demo_2.db').install).toBe('my-demo_2.db');
    expect(parse('--force', '--install', 'a.b.db', '--seed', '7')).toMatchObject({
      install: 'a.b.db',
      seed: 7,
    });
  });

  it('never targets the real database or anything outside the data folder', () => {
    for (const name of [
      'lifelikegame.db',
      '../demo.db',
      'a/b.db',
      'a\\b.db',
      'C:demo.db',
      '.hidden.db',
      'demo',
      'demo.sqlite',
      '.db',
    ]) {
      expect(() => parse('--install', name), name).toThrow(/bare \*\.db file name/);
    }
  });

  it('needs APPDATA for --install', () => {
    expect(() => parseSeedArgs(['--install'], { ...env, appData: undefined })).toThrow(/APPDATA/);
  });

  it('rejects unknown flags and bad numbers', () => {
    expect(() => parse('--nope')).toThrow(/Unknown argument/);
    expect(() => parse('--days', 'abc')).toThrow(/positive integer/);
    expect(() => parse('--seed')).toThrow(/positive integer/);
    expect(() => parse('--out')).toThrow(/needs a value/);
  });

  it('caps the length of the history', () => {
    expect(parse('--days', '99999').days).toBe(3650);
  });
});
