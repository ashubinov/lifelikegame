/**
 * The app's single database context: the client plus one repository per aggregate
 * (docs/01-architecture.md §5). Created once during bootstrap; tests inject their own.
 */
import type { Clock } from '@/domain/time';
import { createDbClient, type DbClient } from './client';
import { createProfileRepo, type ProfileRepo } from './repositories/profileRepo';
import { createSettingsRepo, type SettingsRepo } from './repositories/settingsRepo';
import { openTauriDriver } from './tauriDriver';

export interface Repositories {
  db: DbClient;
  settings: SettingsRepo;
  profile: ProfileRepo;
}

/** Builds every repository over one client. Later milestones add theirs here. */
export function createRepositories(db: DbClient, clock: Clock): Repositories {
  return {
    db,
    settings: createSettingsRepo(db, clock),
    profile: createProfileRepo(db, clock),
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
