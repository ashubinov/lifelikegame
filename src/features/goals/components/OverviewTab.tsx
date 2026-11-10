import { Link } from '@tanstack/react-router';
import { Plus, Quote, Sparkles } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { goalCompletionXp } from '@/domain/gamification/goals';
import { canSetParent } from '@/domain/goals/tree';
import { GOAL_COLORS, GOAL_SIZES } from '@/domain/goals/types';
import type { GoalView } from '@/domain/goals/view';
import { PRIORITIES, type Priority } from '@/domain/tasks/types';
import type { LogicalDate } from '@/domain/time';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { aiEntries } from '../../ai/entries';
import { NativeSelect } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useSetting } from '../../settings/hooks';
import { DateField } from '../../tasks/components/TaskFields';
import { goalActions } from '../actions';
import { useAreas, useGoalsSnapshot } from '../hooks';
import { GOAL_ICON_NAMES } from '../icons';
import { useGoalsUi } from '../store';
import { DraftTextarea, Field, Section } from './fields';
import { GoalCard } from './GoalCard';
import { PaceBadge } from './PaceBadge';
import { ProgressSection } from './ProgressSection';

interface OverviewTabProps {
  view: GoalView;
  today: LogicalDate;
}

/** Why, description, details, progress, pace and sub-goals (docs/features/goals.md "Overview"). */
export function OverviewTab({ view, today }: OverviewTabProps): ReactElement {
  const { t } = useTranslation(['goals', 'tasks']);
  const { goal, pace } = view;
  const snapshot = useGoalsSnapshot();
  const areas = useAreas();
  const completionXp = useSetting('xp.goal_completion');
  const openForm = useGoalsUi((state) => state.openForm);

  const allGoals = snapshot?.goals ?? [];
  const children = allGoals.filter((candidate) => candidate.parentGoalId === goal.id);
  const parentChoices = allGoals.filter(
    (candidate) => candidate.id !== goal.id && canSetParent(allGoals, goal.id, candidate.id),
  );
  const childViews = children.flatMap((child) => {
    const childView = snapshot?.views.get(child.id);
    return childView ? [childView] : [];
  });
  const areasById = new Map(areas.map((area) => [area.id, area]));

  return (
    <div>
      <Section title={t('goals:overview.why')}>
        <div className="rounded-lg border border-accent/30 bg-accent-soft/50 p-3">
          <div className="flex gap-2.5">
            <Quote
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-1.5 shrink-0 text-accent"
            />
            <DraftTextarea
              value={goal.why}
              label={t('goals:overview.why')}
              placeholder={t('goals:overview.why_placeholder')}
              rows={2}
              className="border-transparent bg-transparent text-[14px] hover:border-transparent"
              onCommit={(why) => {
                void goalActions.update(goal.id, { why });
              }}
            />
          </div>
        </div>
      </Section>

      <Section title={t('goals:overview.description')}>
        <DraftTextarea
          value={goal.description}
          label={t('goals:overview.description')}
          placeholder={t('goals:overview.description_placeholder')}
          rows={5}
          onCommit={(description) => {
            void goalActions.update(goal.id, { description });
          }}
        />
      </Section>

      <Section title={t('goals:overview.details')}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Field label={t('goals:form.area')}>
            <NativeSelect
              value={goal.areaId ?? ''}
              onChange={(event) => {
                void goalActions.update(goal.id, {
                  areaId: event.target.value === '' ? null : event.target.value,
                });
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
          <Field label={t('goals:overview.parent')}>
            <NativeSelect
              value={goal.parentGoalId ?? ''}
              onChange={(event) => {
                void goalActions.update(goal.id, {
                  parentGoalId: event.target.value === '' ? null : event.target.value,
                });
              }}
              className="w-full"
            >
              <option value="">{t('goals:overview.no_parent')}</option>
              {parentChoices.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.title}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t('goals:overview.start_date')}>
            <DateField
              label={t('goals:overview.start_date')}
              placeholder={t('goals:form.date_placeholder')}
              today={today}
              value={goal.startDate}
              onChange={(startDate) => {
                void goalActions.update(goal.id, { startDate });
              }}
            />
          </Field>
          <Field label={t('goals:form.target_date')}>
            <DateField
              label={t('goals:form.target_date')}
              placeholder={t('goals:form.date_placeholder')}
              today={today}
              value={goal.targetDate}
              onChange={(targetDate) => {
                void goalActions.update(goal.id, { targetDate });
              }}
            />
          </Field>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-text-muted">{t('goals:size.label')}</span>
            <SegmentedControl
              aria-label={t('goals:size.label')}
              value={goal.size}
              onValueChange={(size) => {
                void goalActions.update(goal.id, { size });
              }}
              options={GOAL_SIZES.map((value) => ({ value, label: t(`goals:size.${value}`) }))}
              className="flex-wrap self-start"
            />
            <p className="text-[12px] text-text-faint">
              {t('goals:size.reward_hint', { xp: goalCompletionXp(goal.size, completionXp) })}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-text-muted">{t('tasks:priority.label')}</span>
            <SegmentedControl
              aria-label={t('tasks:priority.label')}
              value={String(goal.priority) as '0' | '1' | '2' | '3'}
              onValueChange={(value) => {
                void goalActions.update(goal.id, { priority: Number(value) as Priority });
              }}
              options={PRIORITIES.map((value) => ({
                value: String(value) as '0' | '1' | '2' | '3',
                label: t(`tasks:priority.p${value}`),
              }))}
              className="flex-wrap self-start"
            />
          </div>

          <Field label={t('goals:overview.icon')}>
            <NativeSelect
              value={goal.icon ?? ''}
              onChange={(event) => {
                void goalActions.update(goal.id, {
                  icon: event.target.value === '' ? null : event.target.value,
                });
              }}
              className="w-full"
            >
              <option value="">{t('goals:overview.icon_default')}</option>
              {GOAL_ICON_NAMES.map((icon) => (
                <option key={icon} value={icon}>
                  {icon}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-text-muted">{t('goals:overview.color')}</span>
            <div
              role="group"
              aria-label={t('goals:overview.color')}
              className="flex h-8 items-center gap-1.5"
            >
              <button
                type="button"
                aria-label={t('goals:overview.color_default')}
                aria-pressed={goal.color === null}
                onClick={() => {
                  void goalActions.update(goal.id, { color: null });
                }}
                className={cn(
                  'size-4 rounded-full border border-border-strong bg-bg-sunken',
                  goal.color === null && 'ring-2 ring-text ring-offset-1 ring-offset-bg',
                )}
              />
              {GOAL_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={color}
                  aria-pressed={goal.color === color}
                  onClick={() => {
                    void goalActions.update(goal.id, { color });
                  }}
                  className={cn(
                    'size-4 rounded-full',
                    goal.color === color && 'ring-2 ring-text ring-offset-1 ring-offset-bg',
                  )}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>
        </div>
      </Section>

      <Section title={t('goals:overview.progress')}>
        <ProgressSection view={view} hasSubgoals={children.length > 0} />
      </Section>

      <Section title={t('goals:pace.title')}>
        {pace ? (
          <div className="flex flex-wrap items-center gap-3">
            <PaceBadge pace={pace} />
            <p className="text-[13px] text-text-muted">
              {t('goals:pace.summary', {
                progress: Math.round(pace.progress * 100),
                expected: Math.round(pace.expected * 100),
              })}
              {' · '}
              {pace.daysLeft >= 0
                ? t('goals:card.days_left', { count: pace.daysLeft })
                : t('goals:card.days_overdue', { count: -pace.daysLeft })}
            </p>
            {pace.status === 'behind' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void aiEntries.analyseGoal(goal, true);
                }}
              >
                <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
                {t('goals:pace.replan')}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] text-text-muted">
            {goal.status === 'active' ? t('goals:pace.no_deadline') : t('goals:pace.not_active')}
          </p>
        )}
      </Section>

      <Section
        title={t('goals:overview.subgoals')}
        aside={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              openForm({ parentGoalId: goal.id, areaId: goal.areaId });
            }}
          >
            <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
            {t('goals:menu.new_subgoal')}
          </Button>
        }
      >
        {childViews.length === 0 ? (
          <p className="text-[13px] text-text-muted">{t('goals:overview.no_subgoals')}</p>
        ) : (
          <ul className="space-y-0.5">
            {childViews.map((child) => (
              <li key={child.goal.id}>
                <GoalCard
                  view={child}
                  variant="row"
                  showArea={false}
                  area={child.goal.areaId ? areasById.get(child.goal.areaId) : undefined}
                />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <p className="pt-2 text-[12px] text-text-faint">
        <Link to="/goals" className="hover:underline">
          {t('goals:detail.back')}
        </Link>
      </p>
    </div>
  );
}
