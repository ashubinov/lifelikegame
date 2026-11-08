import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { taskActions } from '../actions';
import { useTasksUi } from '../store';

/** "Delete this task?" — shown only when `tasks.confirm_delete` is on. Mounted once in the shell. */
export function DeleteConfirm(): ReactElement {
  const { t } = useTranslation('tasks');
  const pending = useTasksUi((state) => state.pendingDelete);
  const cancel = useTasksUi((state) => state.cancelDelete);

  return (
    <Dialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
      showTitle
      title={t('confirm_delete.title')}
      description={pending ? t('confirm_delete.body', { title: pending.title }) : undefined}
    >
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={cancel}>
          {t('confirm_delete.cancel')}
        </Button>
        <Button
          variant="danger"
          autoFocus
          onClick={() => {
            if (pending) void taskActions.remove(pending.id);
            cancel();
          }}
        >
          {t('confirm_delete.confirm')}
        </Button>
      </div>
    </Dialog>
  );
}
