import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { IconButton } from '../IconButton';
import { useToastStore, type ToastItem } from './toastStore';

function ToastCard({ item }: { item: ToastItem }): ReactElement {
  const { t } = useTranslation('common');
  const dismiss = useToastStore((state) => state.dismiss);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(item.duration);
  const startedAt = useRef(0);

  // The countdown pauses while the pointer is over the toast and resumes with what is left.
  useEffect(() => {
    if (item.duration === 0 || paused) return undefined;
    startedAt.current = Date.now();
    const timer = setTimeout(() => {
      dismiss(item.id);
    }, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
    };
  }, [dismiss, item.duration, item.id, paused]);

  return (
    <div
      role={item.kind === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => {
        setPaused(true);
      }}
      onPointerLeave={() => {
        setPaused(false);
      }}
      className={cn(
        'toast-enter pointer-events-auto flex w-[340px] max-w-[92vw] items-start gap-3 rounded-lg border bg-bg-overlay px-3.5 py-3 shadow-lg',
        item.kind === 'error' ? 'border-danger' : 'border-border',
      )}
    >
      {item.icon ? <span className="shrink-0">{item.icon}</span> : null}
      {item.kind === 'success' ? (
        <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-success" />
      ) : null}
      {item.kind === 'error' ? (
        <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger" />
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-text">{item.title}</p>
        {item.description ? (
          <p className="mt-0.5 text-[12px] text-text-muted">{item.description}</p>
        ) : null}
      </div>
      {item.action ? (
        <button
          type="button"
          onClick={() => {
            item.action?.onClick();
            dismiss(item.id);
          }}
          className="shrink-0 rounded-md px-2 py-0.5 text-[13px] text-accent transition-colors hover:bg-accent-soft"
        >
          {item.action.label}
        </button>
      ) : null}
      <IconButton
        size="sm"
        label={t('close')}
        noTooltip
        onClick={() => {
          dismiss(item.id);
        }}
        icon={<X size={13} strokeWidth={1.75} />}
      />
    </div>
  );
}

/** The bottom-right toast stack (design system §6). Mount once, in the shell. */
export function ToastViewport(): ReactElement {
  const toasts = useToastStore((state) => state.toasts);
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[70] flex flex-col gap-2">
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}
