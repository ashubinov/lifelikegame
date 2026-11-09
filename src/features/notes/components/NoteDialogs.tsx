import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { isInside, joinPath, sanitizeFolder, titleFromPath, basename } from '@/domain/notes/paths';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect } from '@/ui/Input';
import { notesActions } from '../actions';
import { useVaultTree } from '../hooks';
import { getVaultRuntime } from '../runtime';
import { runWithOutsideCheck, useNoteDialogs } from './dialogsStore';
import { NameDialog } from './NameDialog';

/** Every dialog of the Notes page, driven by `useNoteDialogs`. Mounted once. */
export function NoteDialogs(): ReactElement {
  const { t } = useTranslation('notes');
  const request = useNoteDialogs((s) => s.request);
  const closeRequest = useNoteDialogs((s) => s.close);
  const [pickedTarget, setPickedTarget] = useState<string | null>(null);
  const [pickedTemplate, setPickedTemplate] = useState<string | null>(null);
  const close = (): void => {
    setPickedTarget(null);
    setPickedTemplate(null);
    closeRequest();
  };
  const tree = useVaultTree();

  // Folders a note can be moved to: the app folder and everything inside it.
  const folders = useMemo(() => {
    const app = tree?.appFolder ?? '';
    const list = (tree?.entries ?? [])
      .filter((e) => e.dir && isInside(e.path, app))
      .map((e) => e.path);
    return [...new Set([app, ...list])].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [tree]);
  // The pickers start on a sensible default; the user's choice (if any) wins.
  const templates =
    request?.kind === 'from-template' ? getVaultRuntime().notes.listTemplates() : [];
  const target =
    pickedTarget ??
    (request?.kind === 'move'
      ? (folders.find((f) => f !== dirOf(request.path)) ?? folders[0] ?? '')
      : '');
  const template = pickedTemplate ?? templates[0]?.path ?? '';

  const withOutsideCheck = async (
    path: string,
    run: (updateOutside: boolean) => Promise<unknown>,
  ): Promise<void> => {
    close();
    await runWithOutsideCheck(path, run);
  };

  return (
    <>
      <NameDialog
        open={request?.kind === 'new-note'}
        title={t('dialogs.new_note_title')}
        label={t('dialogs.name_label')}
        confirmLabel={t('dialogs.create')}
        onClose={close}
        onSubmit={(title) => {
          const folder = request?.kind === 'new-note' ? request.folder : undefined;
          close();
          void notesActions.create({ title, folder });
        }}
      />
      <NameDialog
        open={request?.kind === 'new-folder'}
        title={t('dialogs.new_folder_title')}
        label={t('dialogs.name_label')}
        confirmLabel={t('dialogs.create')}
        onClose={close}
        onSubmit={(name) => {
          const parent = request?.kind === 'new-folder' ? request.parent : '';
          close();
          void notesActions.createFolder(joinPath(parent, sanitizeFolder(name)));
        }}
      />
      <NameDialog
        open={request?.kind === 'rename-note'}
        title={t('dialogs.rename_title')}
        label={t('dialogs.name_label')}
        initial={request?.kind === 'rename-note' ? titleFromPath(request.path) : ''}
        confirmLabel={t('dialogs.rename')}
        onClose={close}
        onSubmit={(title) => {
          if (request?.kind !== 'rename-note') return;
          const path = request.path;
          void withOutsideCheck(path, (updateOutside) =>
            notesActions.rename(path, title, updateOutside),
          );
        }}
      />
      <NameDialog
        open={request?.kind === 'rename-folder'}
        title={t('dialogs.rename_folder_title')}
        label={t('dialogs.name_label')}
        initial={request?.kind === 'rename-folder' ? basename(request.path) : ''}
        confirmLabel={t('dialogs.rename')}
        onClose={close}
        onSubmit={(name) => {
          if (request?.kind !== 'rename-folder') return;
          const path = request.path;
          close();
          void notesActions.renameFolder(path, name, false);
        }}
      />

      <Dialog
        open={request?.kind === 'move'}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={t('dialogs.move_title')}
        showTitle
      >
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-[12px] text-text-muted">
            {t('dialogs.folder_label')}
            <NativeSelect
              value={target}
              onChange={(event) => {
                setPickedTarget(event.target.value);
              }}
              className="w-full"
            >
              {folders.map((folder) => (
                <option key={folder || '/'} value={folder}>
                  {folder === '' ? t('tree.root') : folder}
                </option>
              ))}
            </NativeSelect>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              {t('dialogs.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (request?.kind !== 'move') return;
                const path = request.path;
                void withOutsideCheck(path, (updateOutside) =>
                  notesActions.move(path, target, updateOutside),
                );
              }}
            >
              {t('dialogs.move')}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={request?.kind === 'delete-note' || request?.kind === 'delete-folder'}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={
          request?.kind === 'delete-folder'
            ? t('dialogs.delete_folder_title')
            : t('dialogs.delete_title')
        }
        description={t('dialogs.delete_body')}
        showTitle
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (!request) return;
              close();
              if (request.kind === 'delete-note') void notesActions.remove(request.path);
              else if (request.kind === 'delete-folder')
                void notesActions.removeFolder(request.path);
            }}
          >
            {t('dialogs.delete')}
          </Button>
        </div>
      </Dialog>

      <NameDialog
        open={request?.kind === 'from-template'}
        title={t('dialogs.from_template_title')}
        label={t('dialogs.name_label')}
        confirmLabel={t('dialogs.create')}
        onClose={close}
        onSubmit={(title) => {
          if (request?.kind !== 'from-template' || template === '') return;
          const folder = request.folder;
          close();
          void notesActions.createFromTemplate(template, title, folder);
        }}
      >
        {templates.length === 0 ? (
          <p className="text-[12px] text-text-muted">{t('dialogs.no_templates')}</p>
        ) : (
          <label className="flex flex-col gap-1.5 text-[12px] text-text-muted">
            {t('dialogs.template_label')}
            <NativeSelect
              value={template}
              onChange={(event) => {
                setPickedTemplate(event.target.value);
              }}
              className="w-full"
            >
              {templates.map((tpl) => (
                <option key={tpl.path} value={tpl.path}>
                  {tpl.title}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
      </NameDialog>

      <Dialog
        open={request?.kind === 'outside'}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={t('dialogs.outside_title')}
        description={t('dialogs.outside_body', {
          count: request?.kind === 'outside' ? request.count : 0,
        })}
        showTitle
      >
        <div className="flex justify-end gap-2">
          {([false, true] as const).map((update) => (
            <Button
              key={String(update)}
              variant={update ? 'primary' : 'ghost'}
              onClick={() => {
                if (request?.kind !== 'outside') return;
                const run = request.run;
                close();
                void run(update);
              }}
            >
              {t(update ? 'dialogs.outside_update' : 'dialogs.outside_skip')}
            </Button>
          ))}
        </div>
      </Dialog>
    </>
  );
}

function dirOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}
