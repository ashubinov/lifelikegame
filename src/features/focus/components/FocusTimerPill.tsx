import { Coffee, Maximize2, Timer } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { breakRemainingSeconds } from '@/domain/focus/cycle';
import { formatCountdown, remainingSeconds } from '@/domain/focus/rules';
import { Button } from '@/ui/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import { useSetting } from '../../settings/hooks';
import { useTaskNode } from '../../tasks/hooks';
import { focusActions } from '../actions';
import { useActiveFocus, useNowMs } from '../hooks';
import { useFocusMode } from '../modeStore';
import { AmbientPicker } from './AmbientPicker';
import { StopFocusButton } from './StopFocusButton';

/**
 * The compact floating timer in the title bar: the countdown of the running session (or break),
 * with the task, stop, the focus overlay and the ambient sound in its popover.
 */
export function FocusTimerPill(): ReactElement | null {
  const { t } = useTranslation('focus');
  const active = useActiveFocus();
  const pause = useSetting('focus.break');
  const now = useNowMs(Boolean(active) || pause !== null);
  const task = useTaskNode(active?.taskId ?? null);
  const openOverlay = useFocusMode((state) => state.setOverlay);

  if (active) {
    const left = remainingSeconds(Date.parse(active.startedAt), active.plannedMinutes, now);
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="mr-1 flex h-6 items-center gap-1.5 rounded-md bg-accent-soft px-2 text-[12px] text-accent transition-colors duration-(--motion-fast) hover:brightness-110"
            aria-label={t('pill.label', { time: formatCountdown(left) })}
          >
            <Timer size={13} strokeWidth={1.75} aria-hidden="true" />
            <span className="tabular">{formatCountdown(left)}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 space-y-3 p-3">
          <div>
            <div className="text-[12px] text-text-muted">{t('pill.focusing')}</div>
            <div className="truncate text-[14px] text-text">{task?.title ?? t('no_task')}</div>
          </div>
          <AmbientPicker compact />
          <div className="flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                openOverlay(true);
              }}
            >
              <Maximize2 size={13} strokeWidth={1.75} aria-hidden="true" />
              {t('overlay.open')}
            </Button>
            <StopFocusButton />
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  if (pause) {
    const left = breakRemainingSeconds(pause, now);
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="mr-1 flex h-6 items-center gap-1.5 rounded-md bg-bg-hover px-2 text-[12px] text-text-muted transition-colors duration-(--motion-fast) hover:text-text"
            aria-label={t('pill.break_label', { time: formatCountdown(left) })}
          >
            <Coffee size={13} strokeWidth={1.75} aria-hidden="true" />
            <span className="tabular">{formatCountdown(left)}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 space-y-3 p-3">
          <div className="text-[13px] text-text">
            {t(pause.kind === 'long' ? 'break.long' : 'break.short')}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void focusActions.endBreak();
              }}
            >
              {t('break.skip')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                void focusActions.start(useFocusMode.getState().lastTaskId);
              }}
            >
              {t('break.again')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    );
  }
  return null;
}
