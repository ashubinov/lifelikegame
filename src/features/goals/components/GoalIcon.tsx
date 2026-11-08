import type { CSSProperties, ReactElement } from 'react';
import { cn } from '@/lib/cn';
import { GOAL_ICONS, FALLBACK_ICON } from '../icons';

interface GoalIconProps {
  name: string | null | undefined;
  /** `#RRGGBB`; falls back to the accent colour. */
  color?: string | null;
  size?: number;
  className?: string;
}

/** A goal's or area's icon on a soft tinted tile. */
export function GoalIcon({ name, color, size = 28, className }: GoalIconProps): ReactElement {
  const Icon = (name ? GOAL_ICONS[name] : undefined) ?? FALLBACK_ICON;
  const style: CSSProperties = color
    ? { color, backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }
    : {};
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, ...style }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md',
        !color && 'bg-accent-soft text-accent',
        className,
      )}
    >
      <Icon size={Math.round(size * 0.55)} strokeWidth={1.75} />
    </span>
  );
}
