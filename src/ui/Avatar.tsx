import type { CSSProperties, ReactElement } from 'react';
import { hueFromString, profileInitials } from '@/domain/profile';
import { cn } from '@/lib/cn';

interface AvatarProps {
  /** Used for the initials and to seed the generated gradient. */
  name: string;
  /** Pixel size: 24 (lists), 32 (sidebar), 96 (profile), 160 (level-up overlay). */
  size?: 24 | 32 | 96 | 160;
  className?: string;
}

/**
 * The fallback avatar: initials on a subtle gradient seeded by the name
 * (docs/features/profile-and-onboarding.md). Image avatars and frames arrive in M5.
 */
export function Avatar({ name, size = 32, className }: AvatarProps): ReactElement {
  const hue = hueFromString(name || 'player');
  const style: CSSProperties = {
    width: size,
    height: size,
    fontSize: Math.round(size * 0.38),
    background: `linear-gradient(135deg, hsl(${hue} 42% 38%), hsl(${(hue + 40) % 360} 46% 26%))`,
  };
  return (
    <span
      aria-hidden="true"
      style={style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-medium text-white/90 select-none',
        className,
      )}
    >
      {profileInitials(name) || '·'}
    </span>
  );
}
