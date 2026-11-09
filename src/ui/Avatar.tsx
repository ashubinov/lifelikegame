import type { CSSProperties, ReactElement } from 'react';
import { hueFromString, profileInitials } from '@/domain/profile';
import { cn } from '@/lib/cn';
import './frames.css';

export type AvatarSize = 24 | 32 | 96 | 160;

interface AvatarProps {
  /** Used for the initials and to seed the generated gradient. */
  name: string;
  /** Pixel size: 24 (lists), 32 (sidebar), 96 (profile), 160 (level-up overlay). */
  size?: AvatarSize;
  /** An image URL; without it the initials avatar is drawn. */
  src?: string | null;
  /** Key of the frame cosmetic (`frame.thin`), drawn as a separate layer around the picture. */
  frame?: string | null;
  className?: string;
}

/** Room reserved around the picture for the frame, so equipping one never shifts the layout. */
function framePadding(size: AvatarSize): number {
  return Math.max(2, Math.round(size * 0.07));
}

/**
 * The avatar: an uploaded picture, or initials on a gradient seeded by the name, with an optional
 * frame layer (docs/features/profile-and-onboarding.md, design system §11).
 */
export function Avatar({ name, size = 32, src, frame, className }: AvatarProps): ReactElement {
  const hue = hueFromString(name || 'player');
  const pad = framePadding(size);
  const face: CSSProperties = {
    width: size,
    height: size,
    fontSize: Math.round(size * 0.38),
    background: `linear-gradient(135deg, hsl(${hue} 42% 38%), hsl(${(hue + 40) % 360} 46% 26%))`,
  };
  return (
    <span
      aria-hidden="true"
      className={cn('relative inline-flex shrink-0 rounded-full', className)}
      style={{ padding: pad }}
    >
      {frame ? <span className="avatar-frame" data-frame={frame} /> : null}
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          style={{ width: size, height: size }}
          className="rounded-full bg-bg-sunken object-cover select-none"
        />
      ) : (
        <span
          style={face}
          className="inline-flex items-center justify-center rounded-full font-medium text-white/90 select-none"
        >
          {profileInitials(name) || '·'}
        </span>
      )}
    </span>
  );
}
