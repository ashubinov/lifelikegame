/**
 * `pnpm seed:demo` — writes a realistic two-year dataset into a SEPARATE SQLite file
 * (docs/testing.md "Test utilities"). The app's own database is never touched.
 *
 *   pnpm seed:demo --install                → %APPDATA%\com.lifelikegame.app\demo.db, ready for the app
 *   pnpm seed:demo                          → demo/lifelikegame-demo.db in the repository
 *   pnpm seed:demo --days 365 --seed 7      → another size / another random story
 *   pnpm seed:demo --out some/where.db --force
 *
 * The app opens a database other than the real one when it is started with the environment
 * variable `LLG_DB=<file>.db` (a bare file name in its data folder; see README.md).
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { getLogicalDate } from '../src/domain/time';
import { applyMigrations, recordSqlxMigrations } from '../tests/utils/sqlite';
import { generateDemoData } from './lib/demoData';
import { parseSeedArgs } from './lib/seedArgs';

function main(): void {
  const args = parseSeedArgs(process.argv.slice(2), {
    appData: process.env.APPDATA,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    cwd: process.cwd(),
  });
  const dayStartHour = 4;
  const today = args.today ?? getLogicalDate(new Date(), dayStartHour, args.timeZone);

  if (existsSync(args.out)) {
    if (!args.force) {
      throw new Error(
        `${args.out} already exists (the app creates an empty one when it is started with LLG_DB before the data exists). Pass --force to replace it.`,
      );
    }
    for (const suffix of ['', '-wal', '-shm']) rmSync(args.out + suffix, { force: true });
  }
  mkdirSync(dirname(args.out), { recursive: true });

  const started = performance.now();
  const db = new Database(args.out);
  db.pragma('foreign_keys = ON');
  applyMigrations(db);
  // The app opens this file through tauri-plugin-sql, which must see the migrations as applied.
  recordSqlxMigrations(db);
  const summary = generateDemoData(db, {
    today,
    days: args.days,
    seed: args.seed,
    timeZone: args.timeZone,
    dayStartHour,
  });
  db.close();
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  console.log(`Demo database written to ${args.out} (${seconds} s)`);
  console.log(
    `  ${String(args.days)} days up to ${today} · ${String(summary.tasks)} tasks (${String(summary.doneTasks)} done) · ` +
      `${String(summary.habitLogs)} habit logs · ${String(summary.xpEvents)} XP events · ` +
      `${String(summary.focusSessions)} focus sessions · ${String(summary.reviews)} reviews · ` +
      `level ${String(summary.levelUps + 1)} (${String(summary.totalXp)} XP)`,
  );
  console.log('');
  if (args.install) {
    console.log('Close LifeLikeGame first (tray → Exit), then start it with the demo database.');
    console.log('Your own data stays untouched; without LLG_DB the app opens it again.');
    console.log(`  PowerShell:  $env:LLG_DB = '${args.install}'; pnpm tauri dev`);
    console.log(`  installed:   $env:LLG_DB = '${args.install}'; & "<path to LifeLikeGame.exe>"`);
  } else {
    console.log('To open it in the app, run again with --install (it writes the file into the');
    console.log('app data folder under a safe name), or copy it there as demo.db yourself and');
    console.log('start the app with LLG_DB=demo.db. Never copy it over lifelikegame.db.');
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
