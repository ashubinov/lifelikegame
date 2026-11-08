/**
 * The app's single database context: the client plus one repository per aggregate
 * (docs/01-architecture.md §5). Created once during bootstrap; tests inject their own.
 */
import type { Clock } from '@/domain/time';
import { createDbClient, type DbClient, type DbExecutor } from './client';
import { createActivityRepo, type ActivityRepo } from './repositories/activityRepo';
import { createAreasRepo, type AreasRepo } from './repositories/areasRepo';
import { createDayClosuresRepo, type DayClosuresRepo } from './repositories/dayClosuresRepo';
import { createGoalsRepo, type GoalsRepo } from './repositories/goalsRepo';
import { createProfileRepo, type ProfileRepo } from './repositories/profileRepo';
import { createSettingsRepo, type SettingsRepo } from './repositories/settingsRepo';
import { createTasksRepo, type TasksRepo } from './repositories/tasksRepo';
import { createXpRepo, type XpRepo } from './repositories/xpRepo';
import { openTauriDriver } from './tauriDriver';

/** Repositories that can run on a plain client or inside a transaction. */
export interface TxRepositories {
  tasks: TasksRepo;
  goals: GoalsRepo;
  areas: AreasRepo;
  xp: XpRepo;
  closures: DayClosuresRepo;
  activity: ActivityRepo;
  profile: ProfileRepo;
}

export interface Repositories extends TxRepositories {
  db: DbClient;
  settings: SettingsRepo;
  /**
   * Runs `fn` in one transaction with repositories bound to it. Everything `fn` reads and
   * writes must go through the `repos` argument (the outer ones would wait forever).
   */
  inTx<T>(fn: (repos: TxRepositories) => Promise<T>): Promise<T>;
}

function createTxRepositories(executor: DbExecutor, clock: Clock): TxRepositories {
  return {
    tasks: createTasksRepo(executor, clock),
    goals: createGoalsRepo(executor, clock),
    areas: createAreasRepo(executor, clock),
    xp: createXpRepo(executor, clock),
    closures: createDayClosuresRepo(executor, clock),
    activity: createActivityRepo(executor, clock),
    profile: createProfileRepo(executor, clock),
  };
}

/** Builds every repository over one client. Later milestones add theirs here. */
export function createRepositories(db: DbClient, clock: Clock): Repositories {
  return {
    db,
    settings: createSettingsRepo(db, clock),
    ...createTxRepositories(db, clock),
    inTx: (fn) => db.transaction((tx) => fn(createTxRepositories(tx, clock))),
  };
}

let current: Repositories | undefined;

/** Opens the SQLite database through the Tauri plugin (applying pending migrations). */
export async function initDatabase(clock: Clock): Promise<Repositories> {
  const driver = await openTauriDriver();
  current = createRepositories(createDbClient(driver), clock);
  return current;
}

export function getRepos(): Repositories {
  if (!current) throw new Error('The database is not initialised yet');
  return current;
}

/** Test seam: replace (or clear) the context. */
export function setRepositories(repos: Repositories | undefined): void {
  current = repos;
}
