import { useNavigate } from '@tanstack/react-router';
import { useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { goalCompletionXp } from '@/domain/gamification/goals';
import { GOAL_SIZES, type GoalSize } from '@/domain/goals/types';
import { PRIORITIES, type Priority } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput, Textarea } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useSetting } from '../../settings/hooks';
import { DateField } from '../../tasks/components/TaskFields';
import { useToday } from '../../tasks/useToday';
import { goalActions } from '../actions';
import { useAreas, useGoalViews } from '../hooks';
import { useGoalsUi, type GoalFormPreset } from '../store';

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Opens when `form` is set in the Goals UI store (the "New goal" button, a goal's menu). */
export function GoalFormDialog(): ReactElement {
  const form = useGoalsUi((state) => state.form);
  const close = useGoalsUi((state) => state.closeForm);
  const { t } = useTranslation('goals');
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={form?.parentGoalId ? t('form.title_subgoal') : t('form.title')}
      showTitle
      className="w-[480px]"
    >
      {/* Mounted only while open, so every opening starts from a clean form. */}
      {form ? <GoalForm preset={form} onClose={close} /> : null}
    </Dialog>
  );
}

function GoalForm({
  preset,
  onClose,
}: {
  preset: GoalFormPreset;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['goals', 'tasks', 'common']);
  const navigate = useNavigate();
  const today = useToday();
  const areas = useAreas();
  const views = useGoalViews();
  const completionXp = useSetting('xp.goal_completion');
  const filterArea = useGoalsUi((state) => state.filter.areaId);

  const parent = preset.parentGoalId
    ? views?.find((view) => view.goal.id === preset.parentGoalId)?.goal
    : undefined;
  const filterAreaId =
    filterArea !== null && areas.some((a) => a.id === filterArea) ? filterArea : null;

  const [title, setTitle] = useState('');
  const [areaId, setAreaId] = useState<string | null>(preset.areaId ?? filterAreaId);
  const [size, setSize] = useState<GoalSize>('medium');
  const [priority, setPriority] = useState<Priority>(1);
  const [targetDate, setTargetDate] = useState<LogicalDate | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (title.trim() === '' || busy) return;
    setBusy(true);
    const goal = await goalActions.create({
      title,
      areaId,
      parentGoalId: preset.parentGoalId ?? null,
      size,
      priority,
      targetDate,
      why,
    });
    setBusy(false);
    if (!goal) return;
    onClose();
    void navigate({ to: '/goals/$goalId', params: { goalId: goal.id } });
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      {parent ? (
        <p className="-mt-1 text-[12px] text-text-muted">
          {t('goals:form.subgoal_of', { title: parent.title })}
        </p>
      ) : null}

      <Field label={t('goals:form.name')}>
        <TextInput
          autoFocus
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          placeholder={t('goals:form.name_placeholder')}
          maxLength={200}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('goals:form.area')}>
          <NativeSelect
            value={areaId ?? ''}
            onChange={(event) => {
              setAreaId(event.target.value === '' ? null : event.target.value);
            }}
            className="w-full"
          >
            <option value="">{t('goals:form.no_area')}</option>
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t('goals:form.target_date')}>
          <FormDate value={targetDate} onChange={setTargetDate} today={today} />
        </Field>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('goals:size.label')}</span>
        <SegmentedControl
          aria-label={t('goals:size.label')}
          value={size}
          onValueChange={setSize}
          options={GOAL_SIZES.map((value) => ({ value, label: t(`goals:size.${value}`) }))}
        />
        <p className="text-[12px] text-text-faint">
          {t('goals:size.reward_hint', { xp: goalCompletionXp(size, completionXp) })}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('tasks:priority.label')}</span>
        <SegmentedControl
          aria-label={t('tasks:priority.label')}
          value={String(priority) as '0' | '1' | '2' | '3'}
          onValueChange={(value) => {
            setPriority(Number(value) as Priority);
          }}
          options={PRIORITIES.map((value) => ({
            value: String(value) as '0' | '1' | '2' | '3',
            label: t(`tasks:priority.p${value}`),
          }))}
        />
      </div>

      <Field label={t('goals:form.why')}>
        <Textarea
          value={why}
          onChange={(event) => {
            setWhy(event.target.value);
          }}
          placeholder={t('goals:form.why_placeholder')}
          rows={3}
        />
      </Field>

      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={title.trim() === '' || busy}>
          {t('goals:form.create')}
        </Button>
      </div>
    </form>
  );
}

function FormDate({
  value,
  onChange,
  today,
}: {
  value: LogicalDate | null;
  onChange: (value: LogicalDate | null) => void;
  today: LogicalDate;
}): ReactElement {
  const { t } = useTranslation('goals');
  return (
    <DateField
      label={t('form.target_date')}
      placeholder={t('form.date_placeholder')}
      today={today}
      value={value}
      onChange={onChange}
    />
  );
}
