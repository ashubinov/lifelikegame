import { Plus, X } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import { skillActions } from '../actions';
import { useSkillEntries, useTaskSkillLinks } from '../hooks';
import { SkillIcon } from '../SkillIcon';
import { SkillPicker } from './SkillPicker';

/**
 * The skills a task feeds (the task sheet): chips with a weight when there are several, and a
 * picker to add more. The task's XP is shared between them proportionally to the weights.
 */
export function TaskSkillsEditor({
  taskId,
  inherited,
}: {
  taskId: string;
  /** A subtask without skills of its own uses its parent's: the sheet says so. */
  inherited?: boolean;
}): ReactElement {
  const { t } = useTranslation('skills');
  const links = useTaskSkillLinks(taskId);
  const entries = useSkillEntries();
  const [open, setOpen] = useState(false);

  if (links === undefined) return <div aria-busy="true" className="h-8" />;
  const byId = new Map(entries.map((entry) => [entry.skill.id, entry]));
  const save = (next: { skillId: string; weight: number }[]): void => {
    void skillActions.setTaskSkills(taskId, next);
  };

  return (
    <div className="flex flex-col gap-2">
      {links.length === 0 ? (
        <p className="text-[12px] text-text-faint">
          {inherited ? t('task_editor.inherited') : t('task_editor.none')}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {links.map((link) => {
            const entry = byId.get(link.skillId);
            if (!entry) return null;
            return (
              <li
                key={link.skillId}
                className="flex items-center gap-2 rounded-md border border-border bg-bg-sunken px-2 py-1"
              >
                <SkillIcon name={entry.skill.icon} color={entry.skill.color} size={22} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-text">
                  {entry.skill.name}
                </span>
                {links.length > 1 ? (
                  <label className="flex items-center gap-1 text-[11px] text-text-faint">
                    {t('task_editor.weight')}
                    <TextInput
                      key={link.weight}
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      defaultValue={link.weight}
                      aria-label={t('task_editor.weight_for', { name: entry.skill.name })}
                      onBlur={(event) => {
                        const weight = Number(event.target.value);
                        if (Number.isFinite(weight) && weight > 0 && weight !== link.weight) {
                          save(
                            links.map((l) => (l.skillId === link.skillId ? { ...l, weight } : l)),
                          );
                        } else {
                          event.target.value = String(link.weight);
                        }
                      }}
                      className="tabular h-6 w-14 px-1 text-right text-[12px]"
                    />
                  </label>
                ) : null}
                <IconButton
                  size="sm"
                  label={t('task_editor.remove', { name: entry.skill.name })}
                  icon={<X size={12} strokeWidth={1.75} />}
                  onClick={() => {
                    save(links.filter((l) => l.skillId !== link.skillId));
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="ghost" className="self-start">
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            {t('task_editor.add')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <SkillPicker
            autoFocus
            exclude={links.map((link) => link.skillId)}
            onPick={(entry) => {
              save([...links, { skillId: entry.skill.id, weight: 1 }]);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
