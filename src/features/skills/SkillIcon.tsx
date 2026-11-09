import type { CSSProperties, ReactElement } from 'react';
import { cn } from '@/lib/cn';
import { SKILL_ICONS } from './icons';
import { Network } from 'lucide-react';

interface SkillIconProps {
  name: string | null | undefined;
  color?: string | null;
  size?: number;
  className?: string;
}

/** An icon on a soft tinted tile (like goals and habits). */
export function SkillIcon({ name, color, size = 28, className }: SkillIconProps): ReactElement {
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
      <SkillGlyph name={name} size={Math.round(size * 0.55)} />
    </span>
  );
}

/** Just the glyph, for places that draw their own tile (the canvas node's ring). */
export function SkillGlyph({
  name,
  size = 16,
  className,
  style,
}: {
  name: string | null | undefined;
  size?: number;
  className?: string;
  style?: CSSProperties;
}): ReactElement {
  const Icon = (name ? SKILL_ICONS[name] : undefined) ?? Network;
  return (
    <Icon size={size} strokeWidth={1.75} aria-hidden="true" className={className} style={style} />
  );
}
