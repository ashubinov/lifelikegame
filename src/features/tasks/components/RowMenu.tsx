import {
  CalendarClock,
  CalendarDays,
  Ban,
  Clock,
  Ellipsis,
  PanelRight,
  Pencil,
  Play,
  RotateCcw,
  Timer,
  Trash2,
} from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/domain/tasks/types';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuSeparator, MenuTrigger } from '@/ui/DropdownMenu';
import { focusActions } from '../../focus/actions';
import type { RowEditor } from '../store';

interface RowMenuProps {
  task: Task;
  onOpenDetails: () => void;
  onEdit: (field: RowEditor) => void;
  onStatus: (status: 'todo' | 'in_progress' | 'cancelled') => void;
  onDelete: () => void;
}

const ICON = { size: 14, strokeWidth: 1.75 } as const;

/** Hover actions of a row: details, quick reschedule and the "more" menu. */
export function RowMenu({
  task,
  onOpenDetails,
  onEdit,
  onStatus,
  onDelete,
}: RowMenuProps): ReactElement {
  const { t } = useTranslation('tasks');
  const open = task.status === 'todo' || task.status === 'in_progress';

  return (
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-(--motion-fast) group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100">
      <IconButton
        size="sm"
        label={t('row.open_details')}
        shortcut="Enter"
        onClick={onOpenDetails}
        icon={<PanelRight {...ICON} />}
      />
      {task.status !== 'done' ? (
        <IconButton
          size="sm"
          label={t('row.schedule')}
          shortcut="D"
          onClick={() => {
            onEdit('date');
          }}
          icon={<CalendarDays {...ICON} />}
        />
      ) : null}
      <MenuRoot>
        <MenuTrigger asChild>
          <IconButton size="sm" label={t('row.more')} icon={<Ellipsis {...ICON} />} />
        </MenuTrigger>
        <MenuContent>
          <MenuItem
            icon={<Pencil {...ICON} />}
            shortcut="E"
            onSelect={() => {
              onEdit('title');
            }}
          >
            {t('row.edit_title')}
          </MenuItem>
          {task.status !== 'done' ? (
            <>
              <MenuItem
                icon={<CalendarClock {...ICON} />}
                shortcut="D"
                onSelect={() => {
                  onEdit('date');
                }}
              >
                {t('row.set_date')}
              </MenuItem>
              <MenuItem
                icon={<Clock {...ICON} />}
                shortcut="T"
                onSelect={() => {
                  onEdit('time');
                }}
              >
                {t('row.set_time')}
              </MenuItem>
            </>
          ) : null}
          <MenuSeparator />
          {open ? (
            <MenuItem
              icon={<Timer {...ICON} />}
              shortcut="F"
              onSelect={() => {
                void focusActions.toggleForTask(task.id);
              }}
            >
              {t('row.focus')}
            </MenuItem>
          ) : null}
          {task.status === 'todo' ? (
            <MenuItem
              icon={<Play {...ICON} />}
              onSelect={() => {
                onStatus('in_progress');
              }}
            >
              {t('row.start')}
            </MenuItem>
          ) : null}
          {task.status === 'in_progress' ? (
            <MenuItem
              icon={<RotateCcw {...ICON} />}
              onSelect={() => {
                onStatus('todo');
              }}
            >
              {t('status.todo')}
            </MenuItem>
          ) : null}
          {open ? (
            <MenuItem
              icon={<Ban {...ICON} />}
              onSelect={() => {
                onStatus('cancelled');
              }}
            >
              {t('row.cancel_task')}
            </MenuItem>
          ) : null}
          {task.status === 'cancelled' ? (
            <MenuItem
              icon={<RotateCcw {...ICON} />}
              onSelect={() => {
                onStatus('todo');
              }}
            >
              {t('row.restore_task')}
            </MenuItem>
          ) : null}
          <MenuSeparator />
          <MenuItem icon={<Trash2 {...ICON} />} tone="danger" shortcut="Del" onSelect={onDelete}>
            {t('row.delete')}
          </MenuItem>
        </MenuContent>
      </MenuRoot>
    </div>
  );
}
