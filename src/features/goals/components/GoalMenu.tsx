import { useNavigate } from '@tanstack/react-router';
import {
  Archive,
  CheckCheck,
  CirclePause,
  CirclePlay,
  ExternalLink,
  Flag,
  FolderPlus,
  MoreHorizontal,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Goal } from '@/domain/goals/types';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuSeparator, MenuTrigger } from '@/ui/DropdownMenu';
import { goalActions } from '../actions';
import { useGoalsUi } from '../store';

interface GoalMenuProps {
  goal: Goal;
  /** Hide "Open" on the goal's own page. */
  showOpen?: boolean;
}

const ICON = { size: 14, strokeWidth: 1.75 } as const;

/** Status changes, sub-goal and delete for one goal. */
export function GoalMenu({ goal, showOpen = true }: GoalMenuProps): ReactElement {
  const { t } = useTranslation('goals');
  const navigate = useNavigate();
  const openForm = useGoalsUi((state) => state.openForm);
  const open = goal.status === 'active' || goal.status === 'paused';

  return (
    <MenuRoot>
      <MenuTrigger asChild>
        <IconButton
          label={t('menu.more')}
          icon={<MoreHorizontal size={15} strokeWidth={1.75} />}
          className="opacity-60 group-hover:opacity-100 data-[state=open]:opacity-100"
        />
      </MenuTrigger>
      <MenuContent>
        {showOpen ? (
          <MenuItem
            icon={<ExternalLink {...ICON} />}
            onSelect={() => {
              void navigate({ to: '/goals/$goalId', params: { goalId: goal.id } });
            }}
          >
            {t('menu.open')}
          </MenuItem>
        ) : null}
        {open ? (
          <MenuItem
            icon={<CheckCheck {...ICON} />}
            onSelect={() => {
              void goalActions.complete(goal.id);
            }}
          >
            {t('menu.complete')}
          </MenuItem>
        ) : null}
        {goal.status === 'completed' ? (
          <MenuItem
            icon={<Undo2 {...ICON} />}
            onSelect={() => {
              void goalActions.reopen(goal.id);
            }}
          >
            {t('menu.reopen')}
          </MenuItem>
        ) : null}
        {goal.status === 'active' ? (
          <MenuItem
            icon={<CirclePause {...ICON} />}
            onSelect={() => {
              void goalActions.setStatus(goal.id, 'paused');
            }}
          >
            {t('menu.pause')}
          </MenuItem>
        ) : null}
        {goal.status === 'paused' ? (
          <MenuItem
            icon={<CirclePlay {...ICON} />}
            onSelect={() => {
              void goalActions.setStatus(goal.id, 'active');
            }}
          >
            {t('menu.resume')}
          </MenuItem>
        ) : null}
        {goal.status === 'abandoned' || goal.status === 'archived' ? (
          <MenuItem
            icon={<RotateCcw {...ICON} />}
            onSelect={() => {
              void goalActions.setStatus(goal.id, 'active');
            }}
          >
            {t('menu.restore')}
          </MenuItem>
        ) : null}
        <MenuItem
          icon={<FolderPlus {...ICON} />}
          onSelect={() => {
            openForm({ parentGoalId: goal.id, areaId: goal.areaId });
          }}
        >
          {t('menu.new_subgoal')}
        </MenuItem>
        <MenuSeparator />
        {open ? (
          <MenuItem
            icon={<Flag {...ICON} />}
            onSelect={() => {
              void goalActions.setStatus(goal.id, 'abandoned');
            }}
          >
            {t('menu.abandon')}
          </MenuItem>
        ) : null}
        {goal.status !== 'archived' ? (
          <MenuItem
            icon={<Archive {...ICON} />}
            onSelect={() => {
              void goalActions.setStatus(goal.id, 'archived');
            }}
          >
            {t('menu.archive')}
          </MenuItem>
        ) : null}
        <MenuItem
          tone="danger"
          icon={<Trash2 {...ICON} />}
          onSelect={() => {
            void goalActions.remove(goal.id);
          }}
        >
          {t('menu.delete')}
        </MenuItem>
      </MenuContent>
    </MenuRoot>
  );
}
