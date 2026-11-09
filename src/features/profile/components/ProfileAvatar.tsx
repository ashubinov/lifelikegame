import type { ReactElement } from 'react';
import { Avatar, type AvatarSize } from '@/ui/Avatar';
import { useAvatarUrl, useProfile } from '../hooks';

interface ProfileAvatarProps {
  size?: AvatarSize;
  className?: string;
}

/** The player's avatar with the equipped frame; updates the moment a cosmetic is equipped. */
export function ProfileAvatar({ size = 32, className }: ProfileAvatarProps): ReactElement {
  const profile = useProfile();
  const src = useAvatarUrl(profile?.avatarPath);
  return (
    <Avatar
      name={profile?.displayName ?? ''}
      size={size}
      src={src}
      frame={profile?.avatarFrameId ?? null}
      className={className}
    />
  );
}
