/**
 * Profile actions (docs/features/profile-and-onboarding.md): name, bio, avatar, equipped frame and
 * title, the onboarding flag and the lifetime stats. Themes and backgrounds are settings, so
 * equipping those lives in `actions.ts`.
 */
import type { Repositories } from '@/db/instance';
import type { Requirement } from '@/domain/achievements/evaluate';
import { requirementKey } from '@/domain/achievements/evaluate';
import { cosmeticState } from '@/domain/cosmetics/catalog';
import type { Profile } from '@/domain/profile';
import { MAX_DISPLAY_NAME_LENGTH } from '@/domain/profile';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type Clock } from '@/domain/time';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { measureRequirements } from '../achievements/measure';

export type ProfileErrorCode = 'cosmetic_not_found' | 'cosmetic_locked' | 'wrong_type';

export class ProfileError extends Error {
  constructor(
    readonly code: ProfileErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ProfileError';
  }
}

export interface ProfileServiceDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
}

export interface LifetimeStats {
  totalXp: number;
  tasksDone: number;
  goalsCompleted: number;
  bestStreak: number;
  focusHours: number;
  skillsMastered: number;
  notesWritten: number;
  achievementsUnlocked: number;
  achievementsTotal: number;
}

const STAT_REQUIREMENTS = {
  tasks: { kind: 'metric', metric: 'tasks_completed', filter: {}, window: null },
  goals: { kind: 'metric', metric: 'goals_completed', filter: {}, window: null },
  mastered: { kind: 'metric', metric: 'skills_mastered', filter: {}, window: null },
  notes: { kind: 'metric', metric: 'notes_created', filter: {}, window: null },
  focus: { kind: 'metric', metric: 'focus_minutes', filter: {}, window: null },
  xp: { kind: 'metric', metric: 'xp_total', filter: {}, window: null },
  streak: { kind: 'streak', scope: 'global', which: 'best' },
} as const satisfies Record<string, Requirement>;

export function createProfileService(deps: ProfileServiceDeps) {
  const { repos, clock, getSettings, timeZone, bus } = deps;

  const changed = (): void => {
    bus.emit({ type: 'profile.changed' });
  };

  async function updateProfile(patch: {
    displayName?: string;
    bio?: string | null;
  }): Promise<Profile> {
    const next: { displayName?: string; bio?: string | null } = {};
    if (patch.displayName !== undefined) {
      next.displayName = patch.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
    }
    if (patch.bio !== undefined) {
      const bio = patch.bio?.trim() ?? '';
      next.bio = bio === '' ? null : bio;
    }
    const profile = await repos.profile.update(next);
    changed();
    return profile;
  }

  async function setAvatarPath(path: string | null): Promise<Profile> {
    const profile = await repos.profile.update({ avatarPath: path });
    changed();
    return profile;
  }

  async function usable(id: string, type: 'frame' | 'title'): Promise<void> {
    const cosmetic = await repos.cosmetics.get(id);
    if (!cosmetic) throw new ProfileError('cosmetic_not_found', `Unknown cosmetic ${id}`);
    if (cosmetic.type !== type) throw new ProfileError('wrong_type', `${id} is not a ${type}`);
    const state = cosmeticState(
      cosmetic.unlock,
      cosmetic.unlockedAt,
      getSettings()['gamification.unlock_all_cosmetics'],
    );
    if (!state.unlocked) throw new ProfileError('cosmetic_locked', `${id} is still locked`);
  }

  async function equipFrame(id: string | null): Promise<void> {
    if (id !== null) await usable(id, 'frame');
    await repos.profile.update({ avatarFrameId: id });
    changed();
  }

  async function equipTitle(id: string | null): Promise<void> {
    if (id !== null) await usable(id, 'title');
    await repos.profile.update({ titleId: id });
    changed();
  }

  async function setOnboardingCompleted(done: boolean): Promise<void> {
    await repos.profile.update({ onboardingCompleted: done });
    changed();
  }

  async function lifetimeStats(): Promise<LifetimeStats> {
    const settings = getSettings();
    const today = getLogicalDate(clock.now(), settings['general.day_start_hour'], timeZone);
    const entries = Object.values(STAT_REQUIREMENTS) as Requirement[];
    const measured = await measureRequirements({ repos, settings, timeZone, today }, entries);
    const value = (requirement: Requirement): number =>
      measured.get(requirementKey(requirement))?.current ?? 0;
    const all = await repos.achievements.list();
    const profile = await repos.profile.get();
    return {
      totalXp: value(STAT_REQUIREMENTS.xp),
      tasksDone: value(STAT_REQUIREMENTS.tasks),
      goalsCompleted: value(STAT_REQUIREMENTS.goals),
      bestStreak: Math.max(value(STAT_REQUIREMENTS.streak), profile.bestStreak),
      focusHours: Math.round((value(STAT_REQUIREMENTS.focus) / 60) * 10) / 10,
      skillsMastered: value(STAT_REQUIREMENTS.mastered),
      notesWritten: value(STAT_REQUIREMENTS.notes),
      achievementsUnlocked: all.filter((a) => a.unlockedAt !== null).length,
      achievementsTotal: all.length,
    };
  }

  return {
    updateProfile,
    setAvatarPath,
    equipFrame,
    equipTitle,
    setOnboardingCompleted,
    lifetimeStats,
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;
