import { useEffect, useRef, useState, type ReactElement } from 'react';
import { cn } from '@/lib/cn';

interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Called while dragging (cheap: live preview). */
  onInput?: (value: number) => void;
  /** Called once the user lets go / stops pressing keys (persist here). */
  onCommit: (value: number) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Text next to the track ("16 px", "72 %"). */
  format?: (value: number) => string;
  disabled?: boolean;
  className?: string;
}

/**
 * A native range input styled with tokens (keyboard and screen readers work for free). The value
 * is committed when the pointer is released or 300 ms after the last key press, so dragging does
 * not write the setting dozens of times.
 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onInput,
  onCommit,
  format,
  disabled,
  className,
  ...aria
}: SliderProps): ReactElement {
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const shown = draft ?? value;

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  const commit = (next: number): void => {
    window.clearTimeout(timer.current);
    setDraft(null);
    if (next !== value) onCommit(next);
  };

  return (
    <span className={cn('flex items-center gap-3', className)}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        aria-valuetext={format ? format(shown) : undefined}
        {...aria}
        onChange={(event) => {
          const next = Number(event.target.value);
          setDraft(next);
          onInput?.(next);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            commit(next);
          }, 300);
        }}
        onPointerUp={(event) => {
          commit(Number(event.currentTarget.value));
        }}
        className="h-1.5 w-40 cursor-pointer accent-(--accent) disabled:cursor-not-allowed disabled:opacity-50"
      />
      {format ? (
        <span className="tabular w-14 text-right text-[12px] text-text-muted">{format(shown)}</span>
      ) : null}
    </span>
  );
}
