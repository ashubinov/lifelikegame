import { Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { PROGRESS_MODES, type ProgressMode } from '@/domain/goals/types';
import type { GoalView } from '@/domain/goals/view';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useFormatters } from '@/ui/useFormatters';
import { goalActions } from '../actions';
import { useMetricLogs } from '../hooks';
import { Field, NumberField } from './fields';

const percent = (value: number): number => Math.round(value * 100);

/** Mode selector and the controls of the chosen mode (docs/features/goals.md "Progress modes"). */
export function ProgressSection({
  view,
  hasSubgoals,
}: {
  view: GoalView;
  hasSubgoals: boolean;
}): ReactElement {
  const { t } = useTranslation('goals');
  const { goal } = view;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <SegmentedControl
          aria-label={t('progress.mode')}
          value={goal.progressMode}
          onValueChange={(progressMode: ProgressMode) => {
            void goalActions.update(goal.id, { progressMode });
          }}
          options={PROGRESS_MODES.map((value) => ({
            value,
            label: t(`progress.mode_${value}`),
          }))}
          className="flex-wrap self-start"
        />
        <p className="text-[12px] text-text-faint">{t(`progress.hint_${goal.progressMode}`)}</p>
      </div>

      {goal.progressMode === 'tasks' ? (
        <p className="text-[13px] text-text-muted">
          {view.tasks.total === 0
            ? t('progress.tasks_none')
            : t('progress.tasks_summary', { done: view.tasks.done, total: view.tasks.total })}
        </p>
      ) : null}

      {goal.progressMode === 'milestones' ? (
        <p className="text-[13px] text-text-muted">
          {view.milestonesTotal === 0
            ? t('progress.milestones_none')
            : t('progress.milestones_summary', {
                done: view.milestonesDone,
                total: view.milestonesTotal,
              })}
        </p>
      ) : null}

      {goal.progressMode === 'metric' ? <MetricEditor view={view} /> : null}
      {goal.progressMode === 'manual' ? <ManualSlider view={view} /> : null}

      {hasSubgoals ? (
        <label className="flex items-start justify-between gap-4 rounded-md border border-border px-3 py-2.5">
          <span>
            <span className="block text-[13px] text-text">{t('progress.include_subgoals')}</span>
            <span className="block text-[12px] text-text-faint">
              {t('progress.include_subgoals_hint')}
            </span>
          </span>
          <Switch
            checked={goal.includeSubgoals}
            aria-label={t('progress.include_subgoals')}
            onCheckedChange={(includeSubgoals) => {
              void goalActions.update(goal.id, { includeSubgoals });
            }}
          />
        </label>
      ) : null}
    </div>
  );
}

function ManualSlider({ view }: { view: GoalView }): ReactElement {
  const { t } = useTranslation('goals');
  const stored = percent(view.goal.manualProgress ?? 0);
  // The value follows the slider while it is dragged; it is saved when the thumb is released.
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? stored;

  const commit = (): void => {
    if (draft !== null && draft !== stored) {
      void goalActions.update(view.goal.id, { manualProgress: draft / 100 });
    }
    setDraft(null);
  };

  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={shown}
        aria-label={t('progress.manual')}
        onChange={(event) => {
          setDraft(Number(event.target.value));
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-1 flex-1 cursor-pointer accent-(--accent)"
      />
      <span className="tabular w-10 text-right text-[13px] text-text">{shown}%</span>
    </div>
  );
}

function MetricEditor({ view }: { view: GoalView }): ReactElement {
  const { t } = useTranslation('goals');
  const f = useFormatters();
  const { goal } = view;
  const logs = useMetricLogs(goal.id);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const unit = goal.metricUnit ?? '';
  const number = Number(value.trim().replace(',', '.'));
  const valid = value.trim() !== '' && Number.isFinite(number);
  const decreasing =
    goal.metricStart !== null && goal.metricTarget !== null && goal.metricTarget < goal.metricStart;

  const log = async (): Promise<void> => {
    if (!valid) return;
    const created = await goalActions.logMetric(goal.id, {
      value: number,
      note: note.trim() || null,
    });
    if (created) {
      setValue('');
      setNote('');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('progress.metric_unit')}>
          <TextInput
            key={unit}
            defaultValue={unit}
            maxLength={20}
            placeholder={t('progress.metric_unit_placeholder')}
            onBlur={(event) => {
              const next = event.target.value.trim();
              if (next !== unit)
                void goalActions.update(goal.id, { metricUnit: next === '' ? null : next });
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
        </Field>
        <Field label={t('progress.metric_start')}>
          <NumberField
            label={t('progress.metric_start')}
            value={goal.metricStart}
            onCommit={(metricStart) => {
              void goalActions.update(goal.id, { metricStart });
            }}
          />
        </Field>
        <Field label={t('progress.metric_target')}>
          <NumberField
            label={t('progress.metric_target')}
            value={goal.metricTarget}
            onCommit={(metricTarget) => {
              void goalActions.update(goal.id, { metricTarget });
            }}
          />
        </Field>
      </div>
      {decreasing ? (
        <p className="-mt-2 text-[12px] text-text-faint">{t('progress.metric_decreasing')}</p>
      ) : null}

      <div className="rounded-md border border-border bg-bg-sunken p-3">
        <p className="mb-2 text-[13px] text-text">
          {t('progress.metric_current')}{' '}
          <span className="tabular font-medium">
            {goal.metricCurrent === null ? '—' : `${f.number(goal.metricCurrent)} ${unit}`.trim()}
          </span>
        </p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void log();
          }}
        >
          <Field label={t('progress.metric_new_value')}>
            <TextInput
              inputMode="decimal"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
              }}
              className="w-28"
            />
          </Field>
          <Field label={t('progress.metric_note')}>
            <TextInput
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
              maxLength={500}
              className="w-56"
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={!valid}>
            {t('progress.metric_log')}
          </Button>
        </form>
      </div>

      {logs.length > 0 ? (
        <ul aria-label={t('progress.metric_history')} className="space-y-0.5">
          {[...logs]
            .reverse()
            .slice(0, 8)
            .map((entry) => (
              <li
                key={entry.id}
                className="group flex items-center gap-3 rounded-md px-2 py-1 text-[12px] text-text-muted hover:bg-bg-hover/60"
              >
                <span className="tabular w-32 shrink-0 text-text-faint">
                  {f.timestampDate(entry.loggedAt)}
                </span>
                <span className="tabular text-text">
                  {f.number(entry.value)} {unit}
                </span>
                <span className="min-w-0 flex-1 truncate">{entry.note}</span>
                <IconButton
                  size="sm"
                  variant="danger"
                  label={t('progress.metric_delete')}
                  onClick={() => {
                    void goalActions.removeMetricLog(goal.id, entry.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  icon={<Trash2 size={12} strokeWidth={1.75} />}
                />
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}
