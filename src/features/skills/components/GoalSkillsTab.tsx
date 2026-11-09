import { Plus, X } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import { skillActions } from '../actions';
import { useGoalSkillIds, useSkillEntries } from '../hooks';
import { SkillIcon } from '../SkillIcon';
import { setSetting } from '../../settings/actions';
import { useSkillsUi } from '../store';
import { SkillPicker } from './SkillPicker';
import { Link } from '@tanstack/react-router';

/** The "Skills" tab of a goal: the skills it develops, with their level, and links to add more. */
export function GoalSkillsTab({ goalId }: { goalId: string }): ReactElement {
  const { t } = useTranslation('skills');
  const ids = useGoalSkillIds(goalId);
  const entries = useSkillEntries();
  const [open, setOpen] = useState(false);

  if (ids === undefined) return <div aria-busy="true" className="py-8" />;
  const linked = ids.flatMap((id) => entries.filter((entry) => entry.skill.id === id));

  const save = (next: string[]): void => {
    void skillActions.setGoalSkills(goalId, next);
  };

  const show = (treeId: string, skillId: string): void => {
    useSkillsUi.getState().select(skillId);
    void setSetting('skills.selected_tree', treeId).catch(() => undefined);
  };

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[12px] font-medium tracking-wider text-text-faint uppercase">
          {t('goal_tab.title')}
        </h3>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm">
              <Plus size={13} strokeWidth={2} aria-hidden="true" />
              {t('goal_tab.add')}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72">
            <SkillPicker
              autoFocus
              exclude={ids}
              onPick={(entry) => {
                save([...ids, entry.skill.id]);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </div>

      {linked.length === 0 ? (
        <EmptyState title={t('goal_tab.empty_title')} hint={t('goal_tab.empty_hint')} />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-bg-elevated">
          {linked.map(({ skill, status, treeName }) => (
            <li key={skill.id} className="flex items-center gap-3 px-3 py-2.5">
              <SkillIcon name={skill.icon} color={skill.color} size={28} />
              <Link
                to="/skills"
                onClick={() => {
                  show(skill.treeId, skill.id);
                }}
                className="min-w-0 flex-1 truncate text-[14px] text-text hover:text-accent"
              >
                {skill.name}
                <span className="ml-2 text-[11px] text-text-faint">{treeName}</span>
              </Link>
              <Chip tone={status.state === 'mastered' ? 'success' : 'neutral'}>
                {status.state === 'locked'
                  ? t('state.locked')
                  : t('node.level', { level: status.effectiveLevel, max: skill.maxLevel })}
              </Chip>
              <IconButton
                size="sm"
                label={t('goal_tab.remove', { name: skill.name })}
                icon={<X size={12} strokeWidth={1.75} />}
                onClick={() => {
                  save(ids.filter((id) => id !== skill.id));
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
