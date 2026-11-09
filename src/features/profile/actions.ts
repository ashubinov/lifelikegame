/**
 * The profile service bound to the real app, plus the actions that need the settings store
 * (equipping a theme or a background) and the avatar store. Components call `profileActions`.
 */
import { getRepos } from '@/db/instance';
import { cosmeticState } from '@/domain/cosmetics/catalog';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { getAvatarStore } from '@/services/avatars';
import { getI18n } from '@/i18n';
import { toast } from '@/ui/toast/toastStore';
import type { SettingValue } from '@/domain/settings/schema';
import { setSettings } from '../settings/actions';
import { useSettingsStore } from '../settings/store';
import { chooseTheme } from '../settings/themeActions';
import { reportActionError } from '../tasks/errors';
import type { EncodedAvatar } from './avatarImage';
import { createProfileService, ProfileError, type ProfileService } from './service';

let service: ProfileService | undefined;

const getSettings = () => useSettingsStore.getState().settings;

export function getProfileService(): ProfileService {
  service ??= createProfileService({
    repos: getRepos(),
    clock: systemClock,
    getSettings,
    timeZone: systemTimeZone(),
    bus,
  });
  return service;
}

/** Test seam. */
export function resetProfileService(): void {
  service = undefined;
}

async function safely<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    reportActionError(error);
    return undefined;
  }
}

/** Throws a `ProfileError` unless the cosmetic exists, has the type and is usable. */
async function requireUsable(
  id: string,
  type: 'theme' | 'background',
): Promise<{ asset: Record<string, unknown> }> {
  const cosmetic = await getRepos().cosmetics.get(id);
  if (!cosmetic) throw new ProfileError('cosmetic_not_found', `Unknown cosmetic ${id}`);
  if (cosmetic.type !== type) throw new ProfileError('wrong_type', `${id} is not a ${type}`);
  const state = cosmeticState(
    cosmetic.unlock,
    cosmetic.unlockedAt,
    getSettings()['gamification.unlock_all_cosmetics'],
  );
  if (!state.unlocked) throw new ProfileError('cosmetic_locked', `${id} is still locked`);
  return cosmetic;
}

export const profileActions = {
  update: (patch: { displayName?: string; bio?: string | null }) =>
    safely(() => getProfileService().updateProfile(patch)),

  /** Stores a cropped avatar and removes the previous file. */
  setAvatar: (encoded: EncodedAvatar) =>
    safely(async () => {
      const store = getAvatarStore();
      const previous = (await getRepos().profile.get()).avatarPath;
      const name = await store.save(encoded.bytes, encoded.extension);
      await getProfileService().setAvatarPath(name);
      if (previous) await store.remove(previous).catch(() => undefined);
    }),

  clearAvatar: () =>
    safely(async () => {
      const previous = (await getRepos().profile.get()).avatarPath;
      await getProfileService().setAvatarPath(null);
      if (previous)
        await getAvatarStore()
          .remove(previous)
          .catch(() => undefined);
    }),

  equipFrame: (id: string | null) => safely(() => getProfileService().equipFrame(id)),
  equipTitle: (id: string | null) => safely(() => getProfileService().equipTitle(id)),

  equipTheme: (cosmeticId: string) =>
    safely(async () => {
      const cosmetic = await requireUsable(cosmeticId, 'theme');
      const themeId = cosmetic.asset.themeId;
      if (typeof themeId !== 'string') return;
      await chooseTheme(themeId);
      bus.emit({ type: 'cosmetics.changed' });
    }),

  equipBackground: (cosmeticId: string) =>
    safely(async () => {
      const cosmetic = await requireUsable(cosmeticId, 'background');
      const background = cosmetic.asset.background;
      if (typeof background !== 'object' || background === null) return;
      // `setSettings` validates the value against the background schema.
      await setSettings({
        'appearance.background': background as SettingValue<'appearance.background'>,
      });
      bus.emit({ type: 'cosmetics.changed' });
      toast.show({ title: getI18n().t('profile:background_saved'), duration: 3500 });
    }),

  setOnboardingCompleted: (done: boolean) =>
    safely(() => getProfileService().setOnboardingCompleted(done)),

  lifetimeStats: () => getProfileService().lifetimeStats(),
};
