import { Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { subtaskProgress, type Task } from '@/domain/tasks/types';
import { Checkbox } from '@/ui/Checkbox';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { rememberXpOrigin } from '../../gamification/xpOrigin';
import { taskActions } from '../actions';

function SubtaskItem({ task }: { task: Task }): ReactElement {
  const { t } = useTranslation('tasks');
  const [draft, setDraft] = useState(task.title);
  const [synced, setSynced] = useState(task.title);
  // Follow external changes (undo, rename elsewhere) unless the user is mid-edit.
  if (task.title !== synced) {
    setSynced(task.title);
    setDraft(task.title);
  }
  const done = task.status === 'done';

  const commit = (): void => {
    const title = draft.trim();
    if (title && title !== task.title) void taskActions.update(task.id, { title });
    else setDraft(task.title);
  };

  return (
    <li
      data-subtask={task.id}
      className="group flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-bg-hover/60"
    >
      <Checkbox
        size="sm"
        checked={done}
        label={t(done ? 'row.reopen' : 'row.complete')}
        onCheckedChange={() => {
          if (!done) {
            rememberXpOrigin(
              task.id,
              document.querySelector(`[data-subtask="${task.id}"] [role="checkbox"]`),
            );
          }
          void taskActions.toggle(task.id);
        }}
      />
      <input
        value={draft}
        aria-label={t('detail.title_label')}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(task.title);
            event.currentTarget.blur();
          }
        }}
        className={
          'h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none ' +
          (done ? 'text-text-faint line-through' : 'text-text')
        }
      />
      <IconButton
        size="sm"
        variant="danger"
        label={t('detail.subtask_delete')}
        onClick={() => {
          void taskActions.remove(task.id);
        }}
        icon={<Trash2 size={13} strokeWidth={1.75} />}
        className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
      />
    </li>
  );
}

interface SubtasksEditorProps {
  parentId: string;
  subtasks: readonly Task[];
}

/** The subtask checklist of a task with an inline "add" line. */
export function SubtasksEditor({ parentId, subtasks }: SubtasksEditorProps): ReactElement {
  const { t } = useTranslation('tasks');
  const [draft, setDraft] = useState('');
  const progress = subtaskProgress(subtasks);

  const add = (): void => {
    const title = draft.trim();
    if (!title) return;
    setDraft('');
    void taskActions.addSubtask(parentId, title);
  };

  return (
    <div>
      {progress.total > 0 ? (
        <p className="tabular mb-1.5 text-[12px] text-text-faint">
          {t('row.subtasks', { done: progress.done, total: progress.total })}
        </p>
      ) : null}
      <ul className="mb-1.5">
        {subtasks.map((task) => (
          <SubtaskItem key={task.id} task={task} />
        ))}
      </ul>
      <TextInput
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            add();
          }
        }}
        aria-label={t('detail.subtask_add')}
        placeholder={t('detail.subtask_add')}
      />
    </div>
  );
}
