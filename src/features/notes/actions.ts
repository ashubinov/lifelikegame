/**
 * Notes actions bound to the live app. Components call `notesActions`; every call is error-safe
 * (a failure becomes a toast). The editor session (open tabs, autosave) is created here, once.
 */
import { isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { NoteRecord } from '@/db/repositories/notesRepo';
import { isWebUrl, obsidianNoteUri } from '@/domain/notes/obsidian';
import { bus } from '@/services/bus';
import { logger } from '@/services/logger';
import { setSettings } from '../settings/actions';
import { useSettingsStore } from '../settings/store';
import { reportActionError } from '../tasks/errors';
import { getVaultRuntime } from './runtime';
import { createEditorSession, type EditorSession } from './session';
import type { RelocateResult, RenamePreview } from './service';

let session: EditorSession | undefined;

export function getEditorSession(): EditorSession {
  if (!session) {
    const rt = getVaultRuntime();
    session = createEditorSession({
      notes: rt.notes,
      bus,
      exists: (path) => rt.index.recordByPath(path) !== undefined,
      persist: (tabs, active) => {
        setSettings({ 'notes.open_tabs': tabs.slice(0, 30), 'notes.active_tab': active }).catch(
          (error: unknown) => {
            logger.warn('could not remember the open notes', error);
          },
        );
      },
    });
    session.start();
  }
  return session;
}

/** Saves every pending edit (a no-op when nothing was ever opened). */
export async function flushEditorSession(): Promise<void> {
  await session?.flushAll();
}

/** Test seam. */
export function resetNotesActions(): void {
  session?.stop();
  session = undefined;
}

async function safely<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    reportActionError(error);
    return undefined;
  }
}

/** Opens a link in the user's default browser (http/https only). */
export async function openExternalUrl(url: string): Promise<void> {
  if (!isWebUrl(url)) return;
  if (isTauri()) await openUrl(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

export const notesActions = {
  open: (path: string) => safely(() => getEditorSession().open(path)),
  close: (path: string) => {
    getEditorSession().close(path);
  },
  activate: (path: string) => safely(() => getEditorSession().activate(path)),
  create: (input: { title: string; folder?: string; content?: string }) =>
    safely(async () => {
      const record = await getVaultRuntime().notes.createNote(input);
      await getEditorSession().open(record.path);
      return record;
    }),
  createFromTemplate: (templatePath: string, title: string, folder?: string) =>
    safely(async () => {
      const record = await getVaultRuntime().notes.createFromTemplate(templatePath, title, folder);
      await getEditorSession().open(record.path);
      return record;
    }),
  createFolder: (path: string) => safely(() => getVaultRuntime().notes.createFolder(path)),
  /** Creates the note a missing link points to, then opens it. */
  followMissing: (target: string) =>
    safely(async () => {
      const record = await getVaultRuntime().notes.createFromLink(target);
      await getEditorSession().open(record.path);
      return record;
    }),
  previewRename: (path: string): Promise<RenamePreview | undefined> =>
    safely(() => getVaultRuntime().notes.previewRename(path)),
  rename: (
    path: string,
    title: string,
    updateOutside = false,
  ): Promise<RelocateResult | undefined> =>
    safely(() => getVaultRuntime().notes.renameNote(path, title, { updateOutside })),
  move: (
    path: string,
    folder: string,
    updateOutside = false,
  ): Promise<RelocateResult | undefined> =>
    safely(() => getVaultRuntime().notes.moveNote(path, folder, { updateOutside })),
  renameFolder: (path: string, name: string, updateOutside = false) =>
    safely(() => getVaultRuntime().notes.renameFolder(path, name, { updateOutside })),
  remove: (path: string) =>
    safely(async () => {
      getEditorSession().close(path);
      await getVaultRuntime().notes.deleteNote(path);
    }),
  removeFolder: (path: string) =>
    safely(async () => {
      const rt = getVaultRuntime();
      for (const record of rt.index.allRecords()) {
        if (record.path.startsWith(`${path}/`)) getEditorSession().close(record.path);
      }
      await rt.notes.deleteFolder(path);
    }),
  /** Today's daily note (created from the template when missing), opened in the editor. */
  openDaily: (date?: string) =>
    safely(async () => {
      const { path } = await getVaultRuntime().notes.openDaily(date);
      await getEditorSession().open(path);
      return path;
    }),
  /** Appends a line to today's note without opening it (the dashboard's quick note). */
  appendToDaily: (text: string) =>
    safely(async () => {
      const result = await getVaultRuntime().notes.appendToDaily(text);
      return result?.path;
    }),
  openInObsidian: (path: string) =>
    safely(async () => {
      const rt = getVaultRuntime();
      const info = rt.index.info();
      if (!info) return;
      try {
        await openUrl(obsidianNoteUri(info.name, path));
      } catch {
        // Obsidian is not installed (or the vault is unknown to it): the default editor will do.
        await rt.fs.openExternal(path);
      }
    }),
  openExternally: (path: string) => safely(() => getVaultRuntime().fs.openExternal(path)),
  reveal: (path: string) => safely(() => getVaultRuntime().fs.reveal(path)),
  /** The vault folder in Explorer. */
  revealVault: () => safely(() => getVaultRuntime().fs.openExternal('')),
  rescan: () =>
    safely(async () => {
      await getVaultRuntime().index.syncAll();
    }),
};

export function entityNotePath(record: NoteRecord | undefined): string | null {
  return record?.path ?? null;
}

/** Restores the tabs of the last session once the vault is ready. */
export async function restoreNotesSession(): Promise<void> {
  const { 'notes.open_tabs': tabs, 'notes.active_tab': active } =
    useSettingsStore.getState().settings;
  await getEditorSession().restore(tabs, active);
}
