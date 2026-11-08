import { useState, type ReactElement, type ReactNode } from 'react';
import { TextInput, Textarea } from '@/ui/Input';

/** A titled block of the goal page. */
export function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}): ReactElement {
  return (
    <section className="border-b border-border py-5 first:pt-0 last:border-b-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[12px] font-medium tracking-wider text-text-faint uppercase">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A label above a control. */
export function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

interface DraftTextareaProps {
  /** The stored text; an outside change (undo) replaces the draft. */
  value: string | null;
  onCommit: (value: string | null) => void;
  label: string;
  placeholder?: string;
  rows?: number;
  className?: string;
}

/** A textarea that saves on blur and resets when the stored value changes elsewhere. */
export function DraftTextarea(props: DraftTextareaProps): ReactElement {
  return <DraftTextareaInner key={props.value ?? ''} {...props} />;
}

function DraftTextareaInner({
  value,
  onCommit,
  label,
  placeholder,
  rows = 4,
  className,
}: DraftTextareaProps): ReactElement {
  const [draft, setDraft] = useState(value ?? '');
  return (
    <Textarea
      value={draft}
      aria-label={label}
      placeholder={placeholder}
      rows={rows}
      className={className}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={() => {
        const next = draft.trim() === '' ? null : draft;
        if (next !== value) onCommit(next);
      }}
    />
  );
}

interface NumberFieldProps {
  value: number | null;
  onCommit: (value: number | null) => void;
  label: string;
  placeholder?: string;
  className?: string;
}

/** A numeric field ("12", "12,5") saved on blur or Enter; empty clears it; junk reverts. */
export function NumberField(props: NumberFieldProps): ReactElement {
  return <NumberFieldInner key={String(props.value)} {...props} />;
}

function NumberFieldInner({
  value,
  onCommit,
  label,
  placeholder,
  className,
}: NumberFieldProps): ReactElement {
  const [draft, setDraft] = useState(value === null ? '' : String(value));

  const commit = (): void => {
    const text = draft.trim().replace(',', '.');
    if (text === '') {
      if (value !== null) onCommit(null);
      return;
    }
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      setDraft(value === null ? '' : String(value));
      return;
    }
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <TextInput
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      className={className}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(value === null ? '' : String(value));
          event.currentTarget.blur();
        }
      }}
    />
  );
}
