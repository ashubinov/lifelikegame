/**
 * Command-line arguments of `pnpm seed:demo`. Kept apart from the script so the rules — above all
 * "never write the real database" — are covered by tests.
 */
import { join, resolve } from 'node:path';

export interface SeedArgs {
  out: string;
  days: number;
  seed: number;
  timeZone: string;
  today: string | null;
  force: boolean;
  /** A bare file name in the app's data folder (`--install`), or `null`. */
  install: string | null;
}

/** The same rule as the Rust side (`migrations::pick_db_file`): a bare `*.db` name. */
export const DEMO_FILE = /^(?!\.)[A-Za-z0-9._-]{1,57}\.db$/;

/** The app's real database; never a target of this script. */
export const REAL_DATABASE = 'lifelikegame.db';

export const DEFAULT_INSTALL_NAME = 'demo.db';

export interface SeedEnv {
  /** `%APPDATA%` — the parent of the app's data folder. */
  appData: string | undefined;
  timeZone: string;
  cwd: string;
}

export function parseSeedArgs(argv: readonly string[], env: SeedEnv): SeedArgs {
  const args: SeedArgs = {
    out: resolve(env.cwd, 'demo', 'lifelikegame-demo.db'),
    days: 730,
    seed: 20261109,
    timeZone: env.timeZone,
    today: null,
    force: false,
    install: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    const number = (): number => {
      const n = Number(value);
      if (!Number.isInteger(n) || n <= 0) {
        throw new Error(`${String(flag)} needs a positive integer`);
      }
      i += 1;
      return n;
    };
    const text = (): string => {
      if (!value) throw new Error(`${String(flag)} needs a value`);
      i += 1;
      return value;
    };
    if (flag === '--out') args.out = resolve(env.cwd, text());
    else if (flag === '--days') args.days = Math.min(number(), 3650);
    else if (flag === '--seed') args.seed = number();
    else if (flag === '--tz') args.timeZone = text();
    else if (flag === '--today') args.today = text();
    else if (flag === '--force') args.force = true;
    else if (flag === '--install') {
      // The file name is optional: `--install` alone means demo.db.
      const named = value !== undefined && !value.startsWith('--');
      const name = named ? value : DEFAULT_INSTALL_NAME;
      if (named) i += 1;
      if (!DEMO_FILE.test(name) || name === REAL_DATABASE) {
        throw new Error(`--install takes a bare *.db file name other than ${REAL_DATABASE}`);
      }
      if (!env.appData) throw new Error('APPDATA is not set; use --out instead');
      args.install = name;
      args.out = join(env.appData, 'com.lifelikegame.app', name);
    } else throw new Error(`Unknown argument: ${String(flag)}`);
  }
  return args;
}
