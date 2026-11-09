import type { CSSProperties, ReactElement } from 'react';
import type { Rarity } from '@/domain/achievements/types';
import { cn } from '@/lib/cn';
import '@/ui/frames.css';
import { ACHIEVEMENT_ICONS, FALLBACK_ICON } from '../icons';

interface RarityIconProps {
  icon: string;
  rarity: Rarity;
  size?: number;
  /** A concealed or locked achievement is drawn dimmed. */
  dimmed?: boolean;
  className?: string;
}

/** An achievement icon inside a thin ring in the colour of its rarity (design system §1, §10). */
export function RarityIcon({
  icon,
  rarity,
  size = 44,
  dimmed = false,
  className,
}: RarityIconProps): ReactElement {
  const Icon = ACHIEVEMENT_ICONS[icon] ?? FALLBACK_ICON;
  const style: CSSProperties = {
    width: size,
    height: size,
    ['--rarity-color' as string]: `var(--rarity-${rarity})`,
  };
  return (
    <span
      aria-hidden="true"
      data-rarity={rarity}
      style={style}
      className={cn(
        'rarity-ring inline-flex shrink-0 items-center justify-center rounded-full bg-bg-sunken',
        dimmed && 'opacity-45 grayscale',
        className,
      )}
    >
      <Icon
        size={Math.round(size * 0.46)}
        strokeWidth={1.75}
        style={{ color: `var(--rarity-${rarity})` }}
      />
    </span>
  );
}
