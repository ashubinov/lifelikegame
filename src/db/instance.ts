/**
 * The app's single database context: the client plus one repository per aggregate
 * (docs/01-architecture.md §5). Created once during bootstrap; tests inject their own.
 */
import type { Clock } from '@/domain/time';
import { createDbClient, type DbClient, type DbExecutor } from './client';
import { createAchievementsRepo, type AchievementsRepo } from './repositories/achievementsRepo';
import { createAiRepo, type AiRepo } from './repositories/aiRepo';
import { createReviewsRepo, type ReviewsRepo } from './repositories/reviewsRepo';
import { createRemindersRepo, type RemindersRepo } from './repositories/remindersRepo';
import { createActivityRepo, type ActivityRepo } from './repositories/activityRepo';
import { createAreasRepo, type AreasRepo } from './repositories/areasRepo';
import { createCosmeticsRepo, type CosmeticsRepo } from './repositories/cosmeticsRepo';
import { createDataRepo, type DataRepo } from './repositories/dataRepo';
import { createThemesRepo, type ThemesRepo } from './repositories/themesRepo';
import { createDayClosuresRepo, type DayClosuresRepo } from './repositories/dayClosuresRepo';
import { createFactsRepo, type FactsRepo } from './repositories/factsRepo';
import { createFocusRepo, type FocusRepo } from './repositories/focusRepo';
import { createGoalsRepo, type GoalsRepo } from './repositories/goalsRepo';
import { createHabitsRepo, type HabitsRepo } from './repositories/habitsRepo';
import { createNotesRepo, type NotesRepo } from './repositories/notesRepo';
import { createProfileRepo, type ProfileRepo } from './repositories/profileRepo';
import { createSettingsRepo, type SettingsRepo } from './repositories/settingsRepo';
import { createSkillsRepo, type SkillsRepo } from './repositories/skillsRepo';
import { createStatsRepo, type StatsRepo } from './repositories/statsRepo';
import { createTasksRepo, type TasksRepo } from './repositories/tasksRepo';
import { createXpRepo, type XpRepo } from './repositories/xpRepo';
import { openTauriDriver } from './tauriDriver';

/** Repositories that can run on a plain client or inside a transaction. */
export interface TxRepositories {
  tasks: TasksRepo;
  goals: GoalsRepo;
  areas: AreasRepo;
  habits: HabitsRepo;
  skills: SkillsRepo;
  xp: XpRepo;
  closures: DayClosuresRepo;
  activity: ActivityRepo;
  profile: ProfileRepo;
  achievements: AchievementsRepo;
  cosmetics: CosmeticsRepo;
  facts: FactsRepo;
  notes: NotesRepo;
  stats: StatsRepo;
  focus: FocusRepo;
  ai: AiRepo;
  reviews: ReviewsRepo;
  reminders: RemindersRepo;
  themes: ThemesRepo;
}

export interface Repositories extends TxRepositories {
  db: DbClient;
  settings: SettingsRepo;
  /** Whole-database export/import and the trash (Settings → Data). */
  data: DataRepo;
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
    habits: createHabitsRepo(executor, clock),
    skills: createSkillsRepo(executor, clock),
    xp: createXpRepo(executor, clock),
    closures: createDayClosuresRepo(executor, clock),
    activity: createActivityRepo(executor, clock),
    profile: createProfileRepo(executor, clock),
    achievements: createAchievementsRepo(executor, clock),
    cosmetics: createCosmeticsRepo(executor, clock),
    facts: createFactsRepo(executor),
    notes: createNotesRepo(executor, clock),
    stats: createStatsRepo(executor),
    focus: createFocusRepo(executor, clock),
    ai: createAiRepo(executor, clock),
    reviews: createReviewsRepo(executor, clock),
    reminders: createRemindersRepo(executor, clock),
    themes: createThemesRepo(executor, clock),
  };
}

/** Builds every repository over one client. Later milestones add theirs here. */
export function createRepositories(db: DbClient, clock: Clock): Repositories {
  return {
    db,
    settings: createSettingsRepo(db, clock),
    data: createDataRepo(db, clock),
    ...createTxRepositories(db, clock),
    inTx: (fn) => db.transaction((tx) => fn(createTxRepositories(tx, clock))),
  };
}

/**
 * The live repositories are kept on `globalThis`, not in a module variable: when the dev server
 * hot-reloads this module, the fresh copy would otherwise start with `undefined` and every action
 * would fail with "The database is not initialised yet" until the window is restarted.
 */
const holder = globalThis as { __lifelikegameRepositories?: Repositories };

/** Opens the SQLite database through the Tauri plugin (applying pending migrations). */
export async function initDatabase(clock: Clock): Promise<Repositories> {
  const driver = await openTauriDriver();
  const repos = createRepositories(createDbClient(driver), clock);
  holder.__lifelikegameRepositories = repos;
  return repos;
}

export function getRepos(): Repositories {
  const repos = holder.__lifelikegameRepositories;
  if (!repos) throw new Error('The database is not initialised yet');
  return repos;
}

/** Test seam: replace (or clear) the context. */
export function setRepositories(repos: Repositories | undefined): void {
  holder.__lifelikegameRepositories = repos;
}
