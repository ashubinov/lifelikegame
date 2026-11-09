import { Check, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import type { SkillState } from '@/domain/skills/state';
import { EntityNotes } from '@/features/notes/components/EntityNotes';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { MiniBarChart } from '@/ui/MiniCharts';
import { ProgressRing } from '@/ui/ProgressRing';
import { useFormatters } from '@/ui/useFormatters';
import { useGoalViews } from '../../goals/hooks';
import { useTasksUi } from '../../tasks/store';
import { skillActions } from '../actions';
import {
  useSkillHabits,
  useSkillsSnapshot,
  useSkillTasks,
  useSkillXpHistory,
  type LinkedTask,
} from '../hooks';
import { SkillIcon } from '../SkillIcon';
import { useSkillsUi } from '../store';
import { ResourcesEditor } from './ResourcesEditor';

const STATE_TONE: Record<SkillState, 'neutral' | 'accent' | 'success'> = {
  locked: 'neutral',
  available: 'neutral',
  in_progress: 'accent',
  mastered: 'success',
};

const MAX_DONE_TASKS = 5;

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="border-b border-border px-4 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-medium tracking-wider text-text-faint uppercase">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The right-hand details of the selected skill (docs/features/skill-tree.md). */
export function SkillDetailPanel({ skillId }: { skillId: string }): ReactElement {
  const { t } = useTranslation('skills');
  const f = useFormatters();
  const snapshot = useSkillsSnapshot();
  const select = useSkillsUi((state) => state.select);
  const openSkillForm = useSkillsUi((state) => state.openSkillForm);
  const openPrerequisite = useSkillsUi((state) => state.openPrerequisiteDialog);
  const openTaskDialog = useSkillsUi((state) => state.openTaskDialog);
  const openTaskDetail = useTasksUi((state) => state.openDetail);
  const tasks = useSkillTasks(skillId);
  const habits = useSkillHabits(skillId);
  const history = useSkillXpHistory(skillId);
  const goals = useGoalViews();

  const skill = snapshot?.skills.find((candidate) => candidate.id === skillId);
  const status = snapshot?.statuses.get(skillId);
  const view = snapshot?.trees.find((candidate) => candidate.tree.id === skill?.treeId);
  if (!snapshot) return <div aria-busy="true" className="p-4" />;
  if (!skill || !status || !view) {
    return <div className="p-4 text-[13px] text-text-muted">{t('detail.not_found')}</div>;
  }

  const { info } = status;
  const byId = new Map(view.skills.map((candidate) => [candidate.id, candidate]));
  const prerequisites = view.edges.filter((edge) => edge.toSkillId === skillId);
  const dependents = view.edges.filter((edge) => edge.fromSkillId === skillId);
  const linkedGoals = (snapshot.goalsBySkill.get(skillId) ?? []).flatMap((goalId) => {
    const goal = goals?.find((candidate) => candidate.goal.id === goalId)?.goal;
    return goal ? [goal] : [];
  });
  const openTasks = (tasks ?? []).filter(
    (task) => task.status === 'todo' || task.status === 'in_progress',
  );
  const doneTasks = (tasks ?? [])
    .filter((task) => task.status === 'done')
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    .slice(0, MAX_DONE_TASKS);

  const levelText = (() => {
    if (status.state === 'locked')
      return t('detail.locked_banked', { xp: f.number(status.bankedXp) });
    if (info.mastered) {
      return info.overflow > 0
        ? t('detail.mastered_overflow', { xp: f.number(info.overflow) })
        : t('detail.mastered');
    }
    return t('detail.to_next', { level: info.level + 1, xp: f.number(info.xpRemaining) });
  })();

  return (
    <div>
      <header className="flex items-start gap-3 border-b border-border px-4 py-4">
        <ProgressRing
          value={status.state === 'locked' ? 0 : info.progress01}
          size={52}
          stroke={3}
          label={t('node.ring', { name: skill.name })}
        >
          <SkillIcon name={skill.icon} color={skill.color} size={28} />
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] font-medium text-text">{skill.name}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip tone={STATE_TONE[status.state]}>{t(`state.${status.state}`)}</Chip>
            <Chip>{t('node.level', { level: status.effectiveLevel, max: skill.maxLevel })}</Chip>
          </div>
        </div>
        <IconButton
          label={t('detail.edit')}
          icon={<Pencil size={14} strokeWidth={1.75} />}
          onClick={() => {
            openSkillForm({ mode: 'edit', skillId });
          }}
        />
        <IconButton
          label={t('detail.close')}
          icon={<X size={14} strokeWidth={1.75} />}
          onClick={() => {
            select(null);
          }}
        />
      </header>

      <Section title={t('detail.progress')}>
        <p className="text-[13px] text-text">{levelText}</p>
        <div
          className="mt-2 h-1 overflow-hidden rounded-full bg-border"
          role="progressbar"
          aria-label={t('detail.xp_bar')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((status.state === 'locked' ? 0 : info.progress01) * 100)}
        >
          <div
            className="h-full rounded-full bg-accent"
            style={{
              width: `${String(Math.round((status.state === 'locked' ? 0 : info.progress01) * 100))}%`,
            }}
          />
        </div>
        <p className="tabular mt-1.5 text-[11px] text-text-faint">
          {t('detail.xp_total', { xp: f.number(status.xp) })}
          {!info.mastered && status.state !== 'locked'
            ? ` · ${t('detail.xp_of', { into: f.number(info.xpIntoLevel), need: f.number(info.xpForNext) })}`
            : ''}
        </p>
      </Section>

      {skill.description || skill.masteryCriteria ? (
        <Section title={t('detail.about')}>
          {skill.description ? (
            <p className="text-[13px] whitespace-pre-wrap text-text-muted">{skill.description}</p>
          ) : null}
          {skill.masteryCriteria ? (
            <div className="mt-2 rounded-md border border-border bg-bg-sunken px-3 py-2">
              <div className="text-[11px] tracking-wider text-text-faint uppercase">
                {t('detail.criteria')}
              </div>
              <p className="mt-0.5 text-[13px] whitespace-pre-wrap text-text">
                {skill.masteryCriteria}
              </p>
            </div>
          ) : null}
        </Section>
      ) : null}

      <Section
        title={t('detail.prerequisites')}
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              openPrerequisite(skillId);
            }}
          >
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            {t('detail.add_prerequisite')}
          </Button>
        }
      >
        {prerequisites.length === 0 ? (
          <p className="text-[12px] text-text-faint">{t('detail.no_prerequisites')}</p>
        ) : (
          <ul className="space-y-1">
            {prerequisites.map((edge) => {
              const from = byId.get(edge.fromSkillId);
              const fromLevel = snapshot.statuses.get(edge.fromSkillId)?.effectiveLevel ?? 0;
              const met = fromLevel >= edge.requiredLevel;
              if (!from) return null;
              return (
                <li key={edge.id} className="group flex items-center gap-2">
                  <span
                    className={met ? 'text-success' : 'text-text-faint'}
                    title={met ? t('detail.met') : t('detail.unmet')}
                  >
                    {met ? (
                      <Check size={14} strokeWidth={2} aria-label={t('detail.met')} />
                    ) : (
                      <Lock size={13} strokeWidth={1.75} aria-label={t('detail.unmet')} />
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      select(from.id);
                    }}
                    className="min-w-0 flex-1 truncate text-left text-[13px] text-text hover:text-accent"
                  >
                    {from.name}
                  </button>
                  <label className="flex items-center gap-1 text-[11px] text-text-faint">
                    {t('detail.required')}
                    <TextInput
                      key={edge.requiredLevel}
                      type="number"
                      min={1}
                      max={from.maxLevel}
                      defaultValue={edge.requiredLevel}
                      aria-label={t('detail.required_for', { name: from.name })}
                      onBlur={(event) => {
                        const next = Math.round(Number(event.target.value));
                        if (Number.isFinite(next) && next !== edge.requiredLevel) {
                          void skillActions.setEdgeLevel(edge.id, next);
                        } else {
                          event.target.value = String(edge.requiredLevel);
                        }
                      }}
                      className="tabular h-6 w-12 px-1 text-right text-[12px]"
                    />
                  </label>
                  <IconButton
                    size="sm"
                    label={t('detail.remove_prerequisite', { name: from.name })}
                    icon={<X size={12} strokeWidth={1.75} />}
                    onClick={() => {
                      void skillActions.removeEdge(edge.id);
                    }}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {dependents.length > 0 ? (
          <div className="mt-3">
            <div className="mb-1 text-[11px] tracking-wider text-text-faint uppercase">
              {t('detail.dependents')}
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {dependents.map((edge) => {
                const to = byId.get(edge.toSkillId);
                return to ? (
                  <li key={edge.id}>
                    <button
                      type="button"
                      onClick={() => {
                        select(to.id);
                      }}
                      className="rounded-md bg-bg-hover px-2 py-0.5 text-[12px] text-text-muted hover:text-text"
                    >
                      {to.name}
                    </button>
                  </li>
                ) : null;
              })}
            </ul>
          </div>
        ) : null}
      </Section>

      <Section title={t('detail.resources')}>
        <ResourcesEditor skill={skill} />
      </Section>

      <Section
        title={t('detail.tasks')}
        action={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              openTaskDialog(skillId);
            }}
          >
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            {t('detail.create_task')}
          </Button>
        }
      >
        {openTasks.length === 0 && doneTasks.length === 0 ? (
          <p className="text-[12px] text-text-faint">{t('detail.no_tasks')}</p>
        ) : (
          <ul className="space-y-0.5">
            {[...openTasks, ...doneTasks].map((task) => (
              <TaskLine
                key={task.id}
                task={task}
                onOpen={() => {
                  openTaskDetail(task.id);
                }}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('detail.habits')}>
        {habits === undefined || habits.length === 0 ? (
          <p className="text-[12px] text-text-faint">{t('detail.no_habits')}</p>
        ) : (
          <ul className="space-y-0.5">
            {habits.map((habit) => (
              <li key={habit.id}>
                <Link
                  to="/habits/$habitId"
                  params={{ habitId: habit.id }}
                  className="block truncate rounded-md px-1 py-1 text-[13px] text-text hover:bg-bg-hover hover:text-accent"
                >
                  {habit.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {linkedGoals.length > 0 ? (
        <Section title={t('detail.goals')}>
          <ul className="flex flex-wrap gap-1.5">
            {linkedGoals.map((goal) => (
              <li key={goal.id}>
                <Link
                  to="/goals/$goalId"
                  params={{ goalId: goal.id }}
                  className="rounded-md bg-bg-hover px-2 py-0.5 text-[12px] text-text-muted hover:text-text"
                >
                  {goal.title}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={t('detail.history')}>
        {history?.some((day) => day.xp !== 0) ? (
          <MiniBarChart
            label={t('detail.history_label')}
            data={history.map((day) => ({ label: day.date, value: Math.max(0, day.xp) }))}
          />
        ) : (
          <p className="text-[12px] text-text-faint">{t('detail.no_history')}</p>
        )}
      </Section>

      <Section title={t('detail.note')}>
        <EntityNotes
          type="skill"
          id={skillId}
          title={skill.name}
          notePath={skill.notePath}
          compact
        />
      </Section>

      <div className="px-4 py-4">
        <Button
          variant="danger"
          onClick={() => {
            select(null);
            void skillActions.deleteSkill(skillId);
          }}
        >
          <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('detail.delete')}
        </Button>
      </div>
    </div>
  );
}

function TaskLine({ task, onOpen }: { task: LinkedTask; onOpen: () => void }): ReactElement {
  const { t } = useTranslation('skills');
  const done = task.status === 'done';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-bg-hover"
      >
        <span
          className={done ? 'text-success' : 'text-text-faint'}
          aria-label={done ? t('detail.task_done') : t('detail.task_open')}
        >
          <Check size={13} strokeWidth={done ? 2.25 : 1.5} />
        </span>
        <span
          className={
            done
              ? 'min-w-0 flex-1 truncate text-[13px] text-text-faint line-through'
              : 'min-w-0 flex-1 truncate text-[13px] text-text'
          }
        >
          {task.title}
        </span>
      </button>
    </li>
  );
}
