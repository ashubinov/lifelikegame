import { useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { TextInput } from './Input';

interface ParsedFieldProps<T> {
  /** Current value (`null` = empty). */
  value: T | null;
  /** How a value is shown when the field is not being edited. */
  format: (value: T) => string;
  /** How a value is shown when editing starts (defaults to `format`). */
  editText?: (value: T) => string;
  /** Turns typed text into a value, or `null` when it cannot be understood. */
  parse: (text: string) => T | null;
  /** Called with the new value, or `null` when the user cleared the field. */
  onCommit: (value: T | null) => void;
  /** Called when the text could not be parsed (so callers can show a hint). */
  onInvalid?: (text: string) => void;
  /** Accessible name. */
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Called after Enter/Escape/blur finished the edit (inline editors close themselves). */
  onDone?: () => void;
  /** Extra controls placed inside the field's right edge (e.g. a calendar button). */
  trailing?: ReactNode;
  className?: string;
}

/**
 * A text field that shows a formatted value and accepts natural input: "завтра", "18:30",
 * "1h30m". Enter or blur commits, Escape cancels, an empty field clears the value, and text
 * that cannot be parsed keeps the field open and marked invalid.
 */
export function ParsedField<T>({
  value,
  format,
  editText,
  parse,
  onCommit,
  onInvalid,
  label,
  placeholder,
  autoFocus,
  onDone,
  trailing,
  className,
}: ParsedFieldProps<T>): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const shown = draft ?? (value === null ? '' : format(value));

  const finish = (): void => {
    setDraft(null);
    setInvalid(false);
    onDone?.();
  };

  const commit = (): void => {
    if (draft === null) {
      finish();
      return;
    }
    const text = draft.trim();
    if (text === '') {
      if (value !== null) onCommit(null);
      finish();
      return;
    }
    const parsed = parse(text);
    if (parsed === null) {
      setInvalid(true);
      onInvalid?.(text);
      return;
    }
    onCommit(parsed);
    finish();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  };

  return (
    <div className={cn('relative flex items-center', className)}>
      <TextInput
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={shown}
        onFocus={(event) => {
          if (draft === null) setDraft(value === null ? '' : (editText ?? format)(value));
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className={trailing ? 'pr-8' : undefined}
      />
      {trailing ? <div className="absolute right-1 flex items-center">{trailing}</div> : null}
    </div>
  );
}
