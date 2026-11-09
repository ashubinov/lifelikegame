import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getRepos } from '@/db/instance';
import type { LevelHistoryEntry } from '@/db/repositories/xpRepo';
import { mimeFor } from '@/domain/avatar';
import { cosmeticState, type CosmeticRow, type CosmeticState } from '@/domain/cosmetics/catalog';
import type { Profile } from '@/domain/profile';
import { getAvatarStore } from '@/services/avatars';
import { useSetting } from '../settings/hooks';

export const profileQueryKey = ['profile'] as const;
export const cosmeticsQueryKey = ['achievements', 'cosmetics'] as const;

/** The single local profile. */
export function useProfile(): Profile | undefined {
  return useQuery({
    queryKey: profileQueryKey,
    queryFn: () => getRepos().profile.get(),
  }).data;
}

/** Every cosmetic with its runtime state. */
export function useCosmetics(): CosmeticRow[] {
  return (
    useQuery({
      queryKey: cosmeticsQueryKey,
      queryFn: () => getRepos().cosmetics.list(),
    }).data ?? []
  );
}

/** A cosmetic's state, honouring "unlock everything". */
export function useCosmeticState(): (cosmetic: CosmeticRow) => CosmeticState {
  const unlockAll = useSetting('gamification.unlock_all_cosmetics');
  return (cosmetic) => cosmeticState(cosmetic.unlock, cosmetic.unlockedAt, unlockAll);
}

/** An object URL for a stored avatar file, or `null` while loading / when there is none. */
export function useAvatarUrl(path: string | null | undefined): string | null {
  // The URL belongs to the path it was made for, so a changed path never shows the old picture.
  const [loaded, setLoaded] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path) return undefined;
    let cancelled = false;
    let created: string | null = null;
    getAvatarStore()
      .read(path)
      .then((bytes) => {
        if (cancelled || !bytes) return;
        created = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeFor(path) }));
        setLoaded({ path, url: created });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [path]);
  return path && loaded?.path === path ? loaded.url : null;
}

/** The level-up history for the profile's mini chart. */
export function useLevelHistory(): LevelHistoryEntry[] | undefined {
  return useQuery({
    queryKey: ['progress', 'level-history'],
    queryFn: () => getRepos().xp.levelHistory(),
  }).data;
}

/** Translates a cosmetic by its id (`frame.thin`, `title.novice`, `bg.dusk`…). */
export function useCosmeticName(): (cosmeticId: string) => string {
  const { t } = useTranslation('profile');
  const translate = t as unknown as (key: string) => string;
  return (cosmeticId) => translate(`cosmetic.${cosmeticId}`);
}
