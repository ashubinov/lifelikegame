import { CornerLeftUp, Sparkles, Trash2 } from 'lucide-react';
import { useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DIFFICULTIES, type Priority, type TaskNode } from '@/domain/tasks/types';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Chip } from '@/ui/Chip';
import { TextInput, Textarea } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useFormatters } from '@/ui/useFormatters';
import { aiEntries } from '../../ai/entries';
import { useProgress } from '../../gamification/hooks';
import { GoalPicker } from '../../goals/components/GoalPicker';
import { TaskSkillsEditor } from '../../skills/components/TaskSkillsEditor';
import { previewTaskXp } from '../../gamification/progress';
import { rememberXpOrigin } from '../../gamification/xpOrigin';
import { useSettingsStore } from '../../settings/store';
import { taskActions } from '../actions';
import { useTaskNode, useTaskXp } from '../hooks';
import { useTasksUi } from '../store';
import { useToday } from '../useToday';
import { DetailPlanning } from './DetailPlanning';
import { RecurrenceSection } from './RecurrenceSection';
import { SubtasksEditor } from './SubtasksEditor';
import { TagsEditor } from './TagsEditor';
import { useDeleteTask } from './useDeleteTask';

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="border-b border-border px-4 py-4 last:border-b-0">
      <h3 className="mb-2.5 text-[12px] font-medium tracking-wider text-text-faint uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

const PRIORITIES: readonly Priority[] = [0, 1, 2, 3];

/** The task sheet that lives in the right panel (docs/features/today-and-tasks.md "Task detail"). */
export function TaskDetail({ taskId }: { taskId: string }): ReactElement {
  const { t } = useTranslation('tasks');
  const f = useFormatters();
  const today = useToday();
  const node = useTaskNode(taskId);
  const progress = useProgress();
  const settings = useSettingsStore((state) => state.settings);
  const openDetail = useTasksUi((state) => state.openDetail);
  const requestDelete = useDeleteTask();
  const earned = useTaskXp([taskId]).get(taskId);

  if (node === undefined)
    return <div className="p-4 text-[13px] text-text-muted" aria-busy="true" />;
  if (node === null) {
    return <div className="p-4 text-[13px] text-text-muted">{t('detail.not_found')}</div>;
  }

  const done = node.status === 'done';
  const xp = done ? (earned ?? 0) : previewTaskXp(node, progress, settings, today);

  return (
    <div>
      <HeaderSection node={node} />
      <Section title={t('status.label')}>
        <div className="flex flex-wrap items-center gap-2">
          {done ? (
            <Chip tone="success" className="h-7 text-[12px]">
              {t('status.done')}
            </Chip>
          ) : (
            <SegmentedControl
              aria-label={t('status.label')}
              value={
                node.status === 'in_progress' || node.status === 'cancelled' ? node.status : 'todo'
              }
              onValueChange={(status) => {
                void taskActions.setStatus(node.id, status);
              }}
              options={[
                { value: 'todo', label: t('status.todo') },
                { value: 'in_progress', label: t('status.in_progress') },
                { value: 'cancelled', label: t('status.cancelled') },
              ]}
            />
          )}
          <Chip
            tone={done ? 'success' : 'accent'}
            className="h-7 text-[12px]"
            title={done ? undefined : t('detail.xp_preview_hint')}
          >
            {done
              ? t('detail.xp_gained', { xp: f.number(xp) })
              : t('detail.xp_preview', { xp: f.number(xp) })}
          </Chip>
        </div>
      </Section>

      <Section title={t('difficulty.label')}>
        <div className="flex flex-col gap-3">
          <SegmentedControl
            aria-label={t('difficulty.label')}
            value={node.difficulty}
            onValueChange={(difficulty) => {
              void taskActions.update(node.id, { difficulty });
            }}
            options={DIFFICULTIES.map((value) => ({ value, label: t(`difficulty.${value}`) }))}
            className="flex-wrap"
          />
          <p className="-mt-1 text-[12px] text-text-faint">
            {t(`difficulty.hint_${node.difficulty}`)}
          </p>
          <SegmentedControl
            aria-label={t('priority.label')}
            value={String(node.priority) as '0' | '1' | '2' | '3'}
            onValueChange={(value) => {
              void taskActions.update(node.id, { priority: Number(value) as Priority });
            }}
            options={PRIORITIES.map((value) => ({
              value: String(value) as '0' | '1' | '2' | '3',
              label: t(`priority.p${value}`),
            }))}
          />
        </div>
      </Section>

      <Section title={t('detail.planning')}>
        <DetailPlanning task={node} today={today} />
      </Section>

      {node.parentTaskId === null && node.status !== 'cancelled' ? (
        <Section title={t('detail.recurrence')}>
          <RecurrenceSection task={node} />
        </Section>
      ) : null}

      {node.parentTaskId === null ? (
        <Section title={t('detail.goal')}>
          <GoalPicker task={node} />
        </Section>
      ) : null}

      <Section title={t('detail.skills')}>
        <TaskSkillsEditor taskId={node.id} inherited={node.parentTaskId !== null} />
      </Section>

      <Section title={t('detail.description')}>
        <DescriptionField node={node} />
      </Section>

      <Section title={t('detail.tags')}>
        <TagsEditor
          tags={node.tags}
          onChange={(tags) => {
            void taskActions.update(node.id, { tags });
          }}
        />
      </Section>

      {node.parentTaskId === null ? (
        <Section title={t('detail.subtasks')}>
          <SubtasksEditor parentId={node.id} subtasks={node.children} />
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            onClick={() => {
              void aiEntries.breakDown(node);
            }}
          >
            <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
            {t('detail.ai_break_down')}
          </Button>
        </Section>
      ) : (
        <ParentLink parentId={node.parentTaskId} onOpen={openDetail} />
      )}

      <Section title={t('detail.activity')}>
        <ul className="space-y-1 text-[12px] text-text-muted">
          <li>{t('detail.created_at', { date: f.timestampDate(node.createdAt) })}</li>
          {node.rolloverCount > 0 ? (
            <li>{t('row.rollover', { count: node.rolloverCount })}</li>
          ) : null}
          {node.completedAt ? (
            <li>{t('detail.completed_at', { date: f.timestampDate(node.completedAt) })}</li>
          ) : null}
        </ul>
      </Section>

      <div className="px-4 py-4">
        <Button
          variant="danger"
          onClick={() => {
            requestDelete(node);
          }}
        >
          <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('detail.delete')}
        </Button>
      </div>
    </div>
  );
}

/** Checkbox + title: the part every task has, kept editable at the top. */
function HeaderSection({ node }: { node: TaskNode }): ReactElement {
  const { t } = useTranslation('tasks');
  const done = node.status === 'done';

  return (
    <div data-detail-header="" className="flex items-start gap-3 border-b border-border px-4 py-4">
      <Checkbox
        className="mt-1.5"
        checked={done}
        label={t(done ? 'row.reopen' : 'row.complete')}
        onCheckedChange={() => {
          if (!done) {
            rememberXpOrigin(
              node.id,
              document.querySelector('[data-detail-header] [role="checkbox"]'),
            );
          }
          void taskActions.toggle(node.id);
        }}
      />
      {/* Keyed by the stored title: an outside change (undo, rename elsewhere) resets the draft. */}
      <TitleField key={node.title} node={node} />
    </div>
  );
}

function TitleField({ node }: { node: TaskNode }): ReactElement {
  const { t } = useTranslation('tasks');
  const [draft, setDraft] = useState(node.title);
  const done = node.status === 'done';

  const commit = (): void => {
    const title = draft.trim();
    if (title && title !== node.title) void taskActions.update(node.id, { title });
    else setDraft(node.title);
  };

  return (
    <TextInput
      value={draft}
      aria-label={t('detail.title_label')}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(node.title);
          event.currentTarget.blur();
        }
      }}
      className={
        'h-9 border-transparent bg-transparent px-1 text-[16px] font-medium hover:border-border ' +
        (done ? 'text-text-faint line-through' : '')
      }
    />
  );
}

function DescriptionField({ node }: { node: TaskNode }): ReactElement {
  // Keyed by the stored text so an outside change (undo) replaces the draft.
  return <DescriptionInput key={node.description ?? ''} node={node} />;
}

function DescriptionInput({ node }: { node: TaskNode }): ReactElement {
  const { t } = useTranslation('tasks');
  const [draft, setDraft] = useState(node.description ?? '');

  return (
    <Textarea
      value={draft}
      aria-label={t('detail.description')}
      placeholder={t('detail.description_placeholder')}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={() => {
        const next = draft.trim() === '' ? null : draft;
        if (next !== node.description) void taskActions.update(node.id, { description: next });
      }}
      rows={4}
    />
  );
}

function ParentLink({
  parentId,
  onOpen,
}: {
  parentId: string;
  onOpen: (id: string) => void;
}): ReactElement {
  const { t } = useTranslation('tasks');
  const parent = useTaskNode(parentId);
  return (
    <Section title={t('detail.subtasks')}>
      <Button
        variant="ghost"
        onClick={() => {
          onOpen(parentId);
        }}
        className="h-auto max-w-full justify-start py-1"
      >
        <CornerLeftUp size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="truncate">
          {parent ? t('detail.parent', { title: parent.title }) : t('detail.open_parent')}
        </span>
      </Button>
    </Section>
  );
}
