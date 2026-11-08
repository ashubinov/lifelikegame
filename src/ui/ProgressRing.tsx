import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface ProgressRingProps {
  /** 0..1 */
  value: number;
  size?: number;
  stroke?: number;
  tone?: 'accent' | 'warning' | 'success';
  /** Accessible name; the percentage is announced as the value. */
  label: string;
  children?: ReactNode;
  className?: string;
}

const TONE: Record<NonNullable<ProgressRingProps['tone']>, string> = {
  accent: 'var(--accent)',
  warning: 'var(--warning)',
  success: 'var(--success)',
};

/** A thin progress ring (design system §1: thin rings instead of chunky bars). */
export function ProgressRing({
  value,
  size = 44,
  stroke = 3,
  tone = 'accent',
  label,
  children,
  className,
}: ProgressRingProps): ReactElement {
  const clamped = Math.min(Math.max(value, 0), 1);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={TONE[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          style={{
            transition:
              'stroke-dashoffset var(--motion-slow) var(--ease), stroke var(--motion-base)',
          }}
        />
      </svg>
      {children ? (
        <div className="absolute inset-0 flex items-center justify-center text-[11px] text-text-muted">
          {children}
        </div>
      ) : null}
    </div>
  );
}
