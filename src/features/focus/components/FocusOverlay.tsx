import { X } from 'lucide-react';
import { useEffect, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCountdown, remainingSeconds } from '@/domain/focus/rules';
import { IconButton } from '@/ui/IconButton';
import { ProgressRing } from '@/ui/ProgressRing';
import { useTaskNode } from '../../tasks/hooks';
import { useActiveFocus, useNowMs } from '../hooks';
import { useFocusMode } from '../modeStore';
import { AmbientPicker } from './AmbientPicker';
import { StopFocusButton } from './StopFocusButton';

/**
 * The focus overlay: dims everything except the current task and the timer. Esc (or the cross)
 * only closes the overlay — the session keeps running in the title bar.
 */
export function FocusOverlay(): ReactElement | null {
  const { t } = useTranslation('focus');
  const open = useFocusMode((state) => state.overlayOpen);
  const setOpen = useFocusMode((state) => state.setOverlay);
  const active = useActiveFocus();
  const now = useNowMs(open && Boolean(active));
  const task = useTaskNode(open ? (active?.taskId ?? null) : null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);

  if (!open || !active) return null;
  const left = remainingSeconds(Date.parse(active.startedAt), active.plannedMinutes, now);
  const total = active.plannedMinutes * 60;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('overlay.label')}
      className="page-enter fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-bg/92 backdrop-blur-md"
    >
      <IconButton
        label={t('overlay.close')}
        shortcut="Esc"
        className="absolute top-10 right-6"
        onClick={() => {
          setOpen(false);
        }}
        icon={<X size={16} strokeWidth={1.75} />}
      />
      <p className="max-w-xl px-6 text-center text-[20px] text-text">
        {task?.title ?? t('no_task')}
      </p>
      <ProgressRing value={1 - left / total} size={220} stroke={3} label={t('progress')}>
        <span className="tabular text-[44px] font-light text-text" aria-live="off">
          {formatCountdown(left)}
        </span>
      </ProgressRing>
      <AmbientPicker />
      <StopFocusButton size="md" />
    </div>
  );
}
