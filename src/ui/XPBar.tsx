import type { ReactElement } from 'react';
import { cn } from '@/lib/cn';

interface XPBarProps {
  /** 0..1 */
  value: number;
  label: string;
  className?: string;
}

/**
 * A slim XP bar with a soft inner glow. `data-xp-bar` marks it as the target of the XP
 * particles (see `features/gamification/components/XpEffects`).
 */
export function XPBar({ value, label, className }: XPBarProps): ReactElement {
  const clamped = Math.min(Math.max(value, 0), 1);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      data-xp-bar=""
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-bg-sunken', className)}
    >
      <div
        className="h-full rounded-full transition-[width] duration-(--motion-slow) ease-app"
        style={{
          width: `${(clamped * 100).toFixed(2)}%`,
          backgroundImage: 'linear-gradient(90deg, var(--xp-bar-from), var(--xp-bar-to))',
          boxShadow: clamped > 0 ? '0 0 8px var(--xp-glow)' : undefined,
        }}
      />
    </div>
  );
}
