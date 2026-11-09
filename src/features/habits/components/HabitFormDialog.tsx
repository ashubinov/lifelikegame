import { useNavigate } from '@tanstack/react-router';
import { useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HABIT_KINDS,
  isCountable,
  type Habit,
  type HabitKind,
  type HabitSchedule,
  type HabitScheduleType,
} from '@/domain/habits/types';
import { DIFFICULTIES, type Difficulty } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput, Textarea } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { useLinkableGoals } from '../../goals/hooks';
import { GOAL_ICON_NAMES } from '../../goals/icons';
import { useSetting } from '../../settings/hooks';
import { useSkillEntries } from '../../skills/hooks';
import { DateField } from '../../tasks/components/TaskFields';
import { useToday } from '../../tasks/useToday';
import { habitActions } from '../actions';
import { useHabitView } from '../hooks';
import { HABIT_COLORS } from '../palette';
import { useHabitsUi, type HabitFormTarget } from '../store';
import { HabitIcon } from './HabitIcon';

const SCHEDULE_TYPES: readonly HabitScheduleType[] = [
  'daily',
  'weekdays',
  'times_per_week',
  'every_n_days',
];

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Opens when `form` is set in the Habits UI store (the "New habit" button, a habit's menu). */
export function HabitFormDialog(): ReactElement {
  const form = useHabitsUi((state) => state.form);
  const close = useHabitsUi((state) => state.closeForm);
  const { t } = useTranslation('habits');
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={form?.mode === 'edit' ? t('form.title_edit') : t('form.title_create')}
      showTitle
      className="max-h-[90vh] w-[520px] overflow-y-auto"
    >
      {/* Mounted only while open, so every opening starts from a clean form. */}
      {form ? <HabitFormLoader target={form} onClose={close} /> : null}
    </Dialog>
  );
}

function HabitFormLoader({
  target,
  onClose,
}: {
  target: HabitFormTarget;
  onClose: () => void;
}): ReactElement | null {
  const editing = useHabitView(target.mode === 'edit' ? target.habitId : '');
  if (target.mode === 'edit') {
    if (!editing) return null;
    return <HabitForm habit={editing.habit} goalId={null} onClose={onClose} />;
  }
  return <HabitForm habit={null} goalId={target.goalId ?? null} onClose={onClose} />;
}

function scheduleOf(
  type: HabitScheduleType,
  days: readonly number[],
  perWeek: number,
  everyN: number,
  startDate: LogicalDate,
): HabitSchedule {
  switch (type) {
    case 'daily':
      return { type: 'daily' };
    case 'weekdays':
      return { type: 'weekdays', days: [...days].sort((a, b) => a - b) };
    case 'times_per_week':
      return { type: 'times_per_week', n: perWeek };
    case 'every_n_days':
      return { type: 'every_n_days', n: everyN, anchor_date: startDate };
  }
}

function HabitForm({
  habit,
  goalId: presetGoalId,
  onClose,
}: {
  habit: Habit | null;
  goalId: string | null;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['habits', 'tasks', 'common']);
  const f = useFormatters();
  const navigate = useNavigate();
  const today = useToday();
  const goals = useLinkableGoals();
  const skillEntries = useSkillEntries();
  const strictLocks = useSetting('skills.strict_locks');
  const difficultyBase = useSetting('xp.difficulty_base');
  const weekStart = useSetting('general.week_start');

  const initial = habit?.schedule;
  const [title, setTitle] = useState(habit?.title ?? '');
  const [icon, setIcon] = useState<string>(habit?.icon ?? 'target');
  const [color, setColor] = useState<string>(habit?.color ?? HABIT_COLORS[0]);
  const [kind, setKind] = useState<HabitKind>(habit?.kind ?? 'boolean');
  const [target, setTarget] = useState(
    String(habit?.targetValue ?? (kind === 'duration' ? 30 : 8)),
  );
  const [scheduleType, setScheduleType] = useState<HabitScheduleType>(initial?.type ?? 'daily');
  const [days, setDays] = useState<number[]>(
    initial?.type === 'weekdays' ? [...initial.days] : [1, 2, 3, 4, 5],
  );
  const [perWeek, setPerWeek] = useState(initial?.type === 'times_per_week' ? initial.n : 3);
  const [everyN, setEveryN] = useState(initial?.type === 'every_n_days' ? initial.n : 2);
  const [difficulty, setDifficulty] = useState<Difficulty>(habit?.difficulty ?? 'easy');
  const [goalId, setGoalId] = useState<string | null>(habit?.goalId ?? presetGoalId);
  const [skillId, setSkillId] = useState<string | null>(habit?.skillId ?? null);
  const [reminder, setReminder] = useState(habit?.reminderTime ?? '');
  const [startDate, setStartDate] = useState<LogicalDate>(habit?.startDate ?? today);
  const [description, setDescription] = useState(habit?.description ?? '');
  const [busy, setBusy] = useState(false);

  const targetValue = Math.max(0.01, Number(target.replace(',', '.')) || 1);
  const weekdayOrder = weekStart === 'sunday' ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];
  const valid = title.trim() !== '' && (scheduleType !== 'weekdays' || days.length > 0) && !busy;

  const toggleDay = (day: number): void => {
    setDays((current) =>
      current.includes(day) ? current.filter((value) => value !== day) : [...current, day],
    );
  };

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const values = {
      title,
      description: description.trim() === '' ? null : description,
      kind,
      targetValue: isCountable(kind) ? targetValue : 1,
      schedule: scheduleOf(scheduleType, days, perWeek, everyN, startDate),
      difficulty,
      goalId,
      skillId,
      reminderTime: reminder === '' ? null : reminder,
      color,
      icon,
      startDate,
    };
    if (habit) {
      const updated = await habitActions.update(habit.id, values);
      setBusy(false);
      if (updated) onClose();
      return;
    }
    const created = await habitActions.create(values);
    setBusy(false);
    if (!created) return;
    onClose();
    void navigate({ to: '/habits/$habitId', params: { habitId: created.id } });
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      <Field label={t('habits:form.name')}>
        <TextInput
          autoFocus
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          placeholder={t('habits:form.name_placeholder')}
          maxLength={200}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('habits:form.icon')}</span>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t('habits:form.icon')}>
          {GOAL_ICON_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={icon === name}
              aria-label={name}
              onClick={() => {
                setIcon(name);
              }}
              className={cn(
                'rounded-md p-0.5 outline-offset-2',
                icon === name ? 'ring-2 ring-accent' : 'hover:bg-bg-hover',
              )}
            >
              <HabitIcon name={name} color={color} size={26} />
            </button>
          ))}
        </div>
        <div className="mt-1 flex gap-1.5" role="radiogroup" aria-label={t('habits:form.color')}>
          {HABIT_COLORS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={color === value}
              aria-label={value}
              onClick={() => {
                setColor(value);
              }}
              style={{ backgroundColor: value }}
              className={cn(
                'size-5 rounded-full outline-offset-2',
                color === value && 'ring-2 ring-text ring-offset-2 ring-offset-bg-overlay',
              )}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('habits:form.kind')}</span>
        <SegmentedControl
          aria-label={t('habits:form.kind')}
          value={kind}
          onValueChange={(next) => {
            setKind(next);
            if (!habit) setTarget(next === 'duration' ? '30' : '8');
          }}
          options={HABIT_KINDS.map((value) => ({ value, label: t(`habits:kind.${value}`) }))}
        />
        <p className="text-[12px] text-text-faint">{t(`habits:kind.hint_${kind}`)}</p>
        {isCountable(kind) ? (
          <Field label={t('habits:form.target')}>
            <span className="flex items-center gap-2">
              <TextInput
                inputMode="decimal"
                value={target}
                onChange={(event) => {
                  setTarget(event.target.value);
                }}
                className="tabular w-24 text-right"
              />
              <span className="text-[13px] text-text-muted">{t(`habits:unit.${kind}`)}</span>
            </span>
          </Field>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('habits:form.schedule')}</span>
        <SegmentedControl
          aria-label={t('habits:form.schedule')}
          value={scheduleType}
          onValueChange={setScheduleType}
          className="flex-wrap"
          options={SCHEDULE_TYPES.map((value) => ({
            value,
            label: t(`habits:form.schedule_${value}`),
          }))}
        />
        {scheduleType === 'weekdays' ? (
          <div className="flex gap-1" role="group" aria-label={t('habits:form.schedule_weekdays')}>
            {weekdayOrder.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={days.includes(day)}
                onClick={() => {
                  toggleDay(day);
                }}
                className={cn(
                  'h-8 min-w-9 rounded-md border px-2 text-[12px] transition-colors',
                  days.includes(day)
                    ? 'border-transparent bg-accent text-text-on-accent'
                    : 'border-border text-text-muted hover:bg-bg-hover',
                )}
              >
                {f.capitalize(f.weekday(day, 'short'))}
              </button>
            ))}
          </div>
        ) : null}
        {scheduleType === 'times_per_week' ? (
          <p className="flex items-center gap-2 text-[13px] text-text-muted">
            <NativeSelect
              aria-label={t('habits:form.per_week')}
              value={perWeek}
              onChange={(event) => {
                setPerWeek(Number(event.target.value));
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
            {t('habits:form.per_week_suffix')}
          </p>
        ) : null}
        {scheduleType === 'every_n_days' ? (
          <p className="flex items-center gap-2 text-[13px] text-text-muted">
            {t('habits:form.every_prefix')}
            <TextInput
              type="number"
              min={2}
              max={365}
              aria-label={t('habits:form.every_n')}
              value={everyN}
              onChange={(event) => {
                setEveryN(Math.min(365, Math.max(2, Math.round(Number(event.target.value) || 2))));
              }}
              className="tabular w-20 text-right"
            />
            {t('habits:form.every_suffix')}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('tasks:difficulty.label')}</span>
        <SegmentedControl
          aria-label={t('tasks:difficulty.label')}
          value={difficulty}
          onValueChange={setDifficulty}
          className="flex-wrap"
          options={DIFFICULTIES.map((value) => ({ value, label: t(`tasks:difficulty.${value}`) }))}
        />
        <p className="text-[12px] text-text-faint">
          {t('habits:form.xp_hint', { xp: difficultyBase[difficulty] })}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('habits:form.goal')}>
          <NativeSelect
            value={goalId ?? ''}
            onChange={(event) => {
              setGoalId(event.target.value === '' ? null : event.target.value);
            }}
            className="w-full"
          >
            <option value="">{t('habits:form.no_goal')}</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t('habits:form.skill')}>
          <NativeSelect
            value={skillId ?? ''}
            onChange={(event) => {
              setSkillId(event.target.value === '' ? null : event.target.value);
            }}
            className="w-full"
          >
            <option value="">{t('habits:form.no_skill')}</option>
            {skillEntries.map((entry) => (
              <option
                key={entry.skill.id}
                value={entry.skill.id}
                disabled={
                  strictLocks &&
                  entry.status.state === 'locked' &&
                  entry.skill.id !== habit?.skillId
                }
              >
                {`${entry.treeName} · ${entry.skill.name}`}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t('habits:form.start_date')}>
          <DateField
            label={t('habits:form.start_date')}
            placeholder={t('habits:form.date_placeholder')}
            today={today}
            value={startDate}
            onChange={(value) => {
              setStartDate(value ?? today);
            }}
          />
        </Field>
        <Field label={t('habits:form.reminder')}>
          <TextInput
            type="time"
            value={reminder}
            onChange={(event) => {
              setReminder(event.target.value);
            }}
          />
        </Field>
      </div>
      <p className="-mt-2 text-[12px] text-text-faint">
        {t('habits:form.reminder_hint')} {skillId ? t('habits:form.skill_hint') : ''}
      </p>

      <Field label={t('habits:form.description')}>
        <Textarea
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          rows={2}
        />
      </Field>

      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid}>
          {habit ? t('habits:form.save') : t('habits:form.create')}
        </Button>
      </div>
    </form>
  );
}
