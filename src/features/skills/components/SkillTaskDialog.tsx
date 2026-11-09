import { useMemo, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { parseQuickAdd } from '@/domain/parse/quickAdd';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput } from '@/ui/Input';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../../tasks/actions';
import { useToday } from '../../tasks/useToday';
import { useSkillsSnapshot } from '../hooks';
import { useSkillsUi } from '../store';

/**
 * "Create task for this skill": the quick-add line, with the skill already attached
 * (docs/features/skill-tree.md "Skill detail panel").
 */
export function SkillTaskDialog(): ReactElement {
  const { t } = useTranslation('skills');
  const skillId = useSkillsUi((state) => state.taskDialogSkillId);
  const close = useSkillsUi((state) => state.openTaskDialog);
  return (
    <Dialog
      open={skillId !== null}
      onOpenChange={(open) => {
        if (!open) close(null);
      }}
      title={t('task_dialog.title')}
      showTitle
      className="w-[480px]"
    >
      {skillId ? (
        <TaskForm
          skillId={skillId}
          onClose={() => {
            close(null);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function TaskForm({ skillId, onClose }: { skillId: string; onClose: () => void }): ReactElement {
  const { t } = useTranslation(['skills', 'tasks', 'common']);
  const snapshot = useSkillsSnapshot();
  const skill = snapshot?.skills.find((candidate) => candidate.id === skillId);
  const today = useToday();
  const weekStart = useSetting('general.week_start');
  const defaultDate = useSetting('tasks.quick_add_default_date');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  // `@goal` and `^skill` are not parsed here: the skill is fixed, and the goal is set elsewhere.
  const parsed = useMemo(
    () => parseQuickAdd(text, { today, weekStart, links: { goals: false, skills: false } }),
    [text, today, weekStart],
  );
  const valid = parsed.title.length > 0 && !busy;

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const created = await taskActions.createFromQuickAdd(
      parsed,
      { defaultDate: defaultDate === 'today' ? today : null, skills: [{ skillId }] },
      today,
    );
    setBusy(false);
    if (created) onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-[13px] text-text-muted">
        {t('skills:task_dialog.hint', { name: skill?.name ?? '' })}
      </p>
      <TextInput
        autoFocus
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        aria-label={t('skills:task_dialog.title')}
        placeholder={t('skills:task_dialog.placeholder')}
        maxLength={500}
      />
      <p className="text-[12px] text-text-faint">{t('tasks:quick_add.hint')}</p>
      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid}>
          {t('skills:task_dialog.create')}
        </Button>
      </div>
    </form>
  );
}
