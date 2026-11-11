import type { ReactElement } from 'react';
import { cn } from '@/lib/cn';

interface ScaleInputProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  /** Accessible names of the five steps ("1 — очень плохо" …). */
  stepLabels: readonly string[];
}

/**
 * A minimal 1–5 scale (docs/features/reviews-journal-focus.md: "minimal icon scale, not emoji
 * faces"): five thin bars of growing height. Clicking the selected step clears it. Arrow keys move
 * the selection (a radio group).
 */
export function ScaleInput({ label, value, onChange, stepLabels }: ScaleInputProps): ReactElement {
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-[13px] text-text-muted">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex items-end gap-1.5"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const current = value ?? 0;
          const next =
            event.key === 'ArrowRight' ? Math.min(5, current + 1) : Math.max(1, current - 1);
          onChange(next);
        }}
      >
        {[1, 2, 3, 4, 5].map((step) => {
          const active = value !== null && step <= value;
          const selected = value === step;
          return (
            <button
              key={step}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={stepLabels[step - 1] ?? String(step)}
              tabIndex={selected || (value === null && step === 1) ? 0 : -1}
              onClick={() => {
                onChange(selected ? null : step);
              }}
              className="group flex h-7 w-6 items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span
                className={cn(
                  'w-1.5 rounded-full transition-colors duration-(--motion-fast)',
                  active ? 'bg-accent' : 'bg-border-strong group-hover:bg-text-faint',
                )}
                style={{ height: `${String(6 + step * 4)}px` }}
              />
            </button>
          );
        })}
        <span className="tabular ml-2 w-6 text-[12px] text-text-muted">
          {value === null ? '—' : `${String(value)}/5`}
        </span>
      </div>
    </div>
  );
}
