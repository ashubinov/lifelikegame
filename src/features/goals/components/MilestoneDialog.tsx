import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { milestoneXp } from '@/domain/gamification/goals';
import type { Goal, Milestone } from '@/domain/goals/types';
import type { LogicalDate } from '@/domain/time';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput, Textarea } from '@/ui/Input';
import { useSetting } from '../../settings/hooks';
import { DateField } from '../../tasks/components/TaskFields';
import { goalActions } from '../actions';
import { Field } from './fields';

interface MilestoneDialogProps {
  /** The milestone being edited; the dialog is closed while this is `null`. */
  milestone: Milestone | null;
  goal: Goal;
  today: LogicalDate;
  onClose: () => void;
}

/** Edit a milestone's title, description, due date and XP reward. */
export function MilestoneDialog({
  milestone,
  goal,
  today,
  onClose,
}: MilestoneDialogProps): ReactElement {
  const { t } = useTranslation('goals');
  return (
    <Dialog
      open={milestone !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('milestones.edit_title')}
      showTitle
      className="w-[460px]"
    >
      {milestone ? (
        <MilestoneForm milestone={milestone} goal={goal} today={today} onClose={onClose} />
      ) : null}
    </Dialog>
  );
}

function MilestoneForm({
  milestone,
  goal,
  today,
  onClose,
}: {
  milestone: Milestone;
  goal: Goal;
  today: LogicalDate;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['goals', 'common']);
  const base = useSetting('xp.milestone_base');
  const [title, setTitle] = useState(milestone.title);
  const [description, setDescription] = useState(milestone.description ?? '');
  const [dueDate, setDueDate] = useState<LogicalDate | null>(milestone.dueDate);
  const [reward, setReward] = useState(
    milestone.xpReward === null ? '' : String(milestone.xpReward),
  );

  const rewardNumber = reward.trim() === '' ? null : Number(reward.trim());
  const rewardValid =
    rewardNumber === null ||
    (Number.isInteger(rewardNumber) && rewardNumber >= 0 && rewardNumber <= 100_000);
  const canSave = title.trim() !== '' && rewardValid;

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!canSave) return;
    const saved = await goalActions.updateMilestone(milestone.id, {
      title,
      description,
      dueDate,
      xpReward: rewardNumber,
    });
    if (saved) onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      <Field label={t('goals:milestones.name')}>
        <TextInput
          autoFocus
          value={title}
          maxLength={200}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </Field>
      <Field label={t('goals:milestones.description')}>
        <Textarea
          value={description}
          rows={3}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('goals:milestones.due_date')}>
          <DateField
            label={t('goals:milestones.due_date')}
            placeholder={t('goals:form.date_placeholder')}
            today={today}
            value={dueDate}
            onChange={setDueDate}
          />
        </Field>
        <Field label={t('goals:milestones.reward_label')}>
          <TextInput
            inputMode="numeric"
            value={reward}
            aria-invalid={!rewardValid || undefined}
            placeholder={String(milestoneXp(goal.size, null, base))}
            onChange={(event) => {
              setReward(event.target.value);
            }}
          />
        </Field>
      </div>
      <p className="-mt-1.5 text-[12px] text-text-faint">
        {t('goals:milestones.reward_hint', { xp: milestoneXp(goal.size, null, base) })}
      </p>
      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!canSave}>
          {t('common:save')}
        </Button>
      </div>
    </form>
  );
}
