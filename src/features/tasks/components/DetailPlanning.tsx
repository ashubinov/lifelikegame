import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { taskActions } from '../actions';
import { DateField, DurationField, TimeField } from './TaskFields';

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

interface DetailPlanningProps {
  task: Task;
  today: LogicalDate;
}

/** Date, time, block length, deadline and estimate — each saved the moment it is committed. */
export function DetailPlanning({ task, today }: DetailPlanningProps): ReactElement {
  const { t } = useTranslation('tasks');
  const update = (patch: Parameters<typeof taskActions.update>[1]): void => {
    void taskActions.update(task.id, patch);
  };

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-3">
      <Field label={t('detail.date')}>
        <DateField
          label={t('detail.date')}
          placeholder={t('detail.date_placeholder')}
          today={today}
          value={task.scheduledDate}
          onChange={(scheduledDate) => {
            update({ scheduledDate });
          }}
        />
      </Field>
      <Field label={t('detail.time')}>
        <TimeField
          label={t('detail.time')}
          placeholder={t('detail.time_placeholder')}
          value={task.scheduledTime}
          onChange={(scheduledTime) => {
            update({ scheduledTime });
          }}
        />
      </Field>
      <Field label={t('detail.due')}>
        <DateField
          label={t('detail.due')}
          placeholder={t('detail.date_placeholder')}
          today={today}
          value={task.dueDate}
          onChange={(dueDate) => {
            update({ dueDate });
          }}
        />
      </Field>
      <Field label={t('detail.estimate')}>
        <DurationField
          label={t('detail.estimate')}
          placeholder={t('detail.duration_placeholder')}
          value={task.estimateMinutes}
          onChange={(estimateMinutes) => {
            update({ estimateMinutes });
          }}
        />
      </Field>
      {task.scheduledTime ? (
        <Field label={t('detail.duration')}>
          <DurationField
            label={t('detail.duration')}
            placeholder={t('detail.duration_placeholder')}
            value={task.durationMinutes}
            onChange={(durationMinutes) => {
              update({ durationMinutes });
            }}
          />
        </Field>
      ) : null}
    </div>
  );
}
