import { Play, Square } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MAX_PLANNED_MINUTES,
  MIN_PLANNED_MINUTES,
  clampPlannedMinutes,
  elapsedMinutes,
  formatCountdown,
  remainingSeconds,
} from '@/domain/focus/rules';
import { Button } from '@/ui/Button';
import { NativeSelect, TextInput } from '@/ui/Input';
import { ProgressRing } from '@/ui/ProgressRing';
import { focusActions } from '../../../focus/actions';
import { useActiveFocus, useNowMs } from '../../../focus/hooks';
import { useSetting } from '../../../settings/hooks';
import { useTasksOverview, useTodayView } from '../../../tasks/hooks';
import { WidgetLoading } from './parts';

/** A simple focus timer: pick a task (or none), start, and it counts down from timestamps. */
export function FocusTimerWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const active = useActiveFocus();
  const length = useSetting('focus.length_minutes');
  const view = useTodayView();
  const overview = useTasksOverview();
  const [taskId, setTaskId] = useState('');
  const [minutes, setMinutes] = useState<string | null>(null);
  const now = useNowMs(Boolean(active));

  if (active === undefined) return <WidgetLoading />;

  if (active) {
    const started = Date.parse(active.startedAt);
    const left = remainingSeconds(started, active.plannedMinutes, now);
    const total = active.plannedMinutes * 60;
    const task = overview?.open.find((entry) => entry.id === active.taskId);
    return (
      <div className="flex flex-col items-center gap-3 py-1 text-center">
        <ProgressRing value={1 - left / total} size={92} stroke={4} label={t('focus.progress')}>
          <span className="tabular text-[18px] text-text" aria-live="off">
            {formatCountdown(left)}
          </span>
        </ProgressRing>
        <p className="max-w-full truncate text-[13px] text-text-muted">
          {task?.title ?? t('focus.no_task')}
        </p>
        <Button
          size="sm"
          onClick={() => {
            void focusActions.stop();
          }}
        >
          <Square size={13} strokeWidth={1.75} aria-hidden="true" />
          {elapsedMinutes(started, now, active.plannedMinutes) < MIN_PLANNED_MINUTES
            ? t('focus.cancel')
            : t('focus.stop')}
        </Button>
      </div>
    );
  }

  const tasks = [...(view?.overdue ?? []), ...(view?.today ?? [])];
  const value = minutes ?? String(length);
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        void focusActions.start(taskId || null, clampPlannedMinutes(Number(value)));
      }}
    >
      <label className="flex flex-col gap-1 text-[12px] text-text-faint">
        {t('focus.task')}
        <NativeSelect
          value={taskId}
          onChange={(event) => {
            setTaskId(event.target.value);
          }}
        >
          <option value="">{t('focus.no_task')}</option>
          {tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {task.title}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="flex items-center justify-between gap-2 text-[12px] text-text-faint">
        {t('focus.minutes')}
        <TextInput
          type="number"
          inputMode="numeric"
          min={MIN_PLANNED_MINUTES}
          max={MAX_PLANNED_MINUTES}
          value={value}
          className="tabular w-20 text-right"
          onChange={(event) => {
            setMinutes(event.target.value);
          }}
        />
      </label>
      <Button type="submit" variant="primary" size="sm">
        <Play size={13} strokeWidth={1.75} aria-hidden="true" />
        {t('focus.start')}
      </Button>
    </form>
  );
}
