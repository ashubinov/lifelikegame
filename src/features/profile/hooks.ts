import { useQuery } from '@tanstack/react-query';
import { getRepos } from '@/db/instance';
import type { Profile } from '@/domain/profile';

export const profileQueryKey = ['profile'] as const;

/** The single local profile. */
export function useProfile(): Profile | undefined {
  return useQuery({
    queryKey: profileQueryKey,
    queryFn: () => getRepos().profile.get(),
  }).data;
}
