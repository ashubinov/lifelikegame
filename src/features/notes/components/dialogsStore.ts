import { create } from 'zustand';
import { notesActions } from '../actions';

export type DialogRequest =
  | { kind: 'new-note'; folder?: string }
  | { kind: 'new-folder'; parent: string }
  | { kind: 'rename-note'; path: string }
  | { kind: 'rename-folder'; path: string }
  | { kind: 'move'; path: string }
  | { kind: 'delete-note'; path: string }
  | { kind: 'delete-folder'; path: string }
  | { kind: 'from-template'; folder?: string }
  /** Files outside the app folder link to a note that is being renamed: ask first. */
  | { kind: 'outside'; count: number; run: (updateOutside: boolean) => Promise<unknown> };

interface DialogsUi {
  request: DialogRequest | null;
  open: (request: DialogRequest) => void;
  close: () => void;
}

/** Any part of the app can ask the Notes page to show one of its dialogs. */
export const useNoteDialogs = create<DialogsUi>()((set) => ({
  request: null,
  open: (request) => {
    set({ request });
  },
  close: () => {
    set({ request: null });
  },
}));

/**
 * Runs a rename / move. When notes outside the app folder link to the note, the user is asked
 * first whether to update those links (docs/obsidian.md).
 */
export async function runWithOutsideCheck(
  path: string,
  run: (updateOutside: boolean) => Promise<unknown>,
): Promise<void> {
  const preview = await notesActions.previewRename(path);
  if (preview && preview.outside > 0) {
    useNoteDialogs.getState().open({ kind: 'outside', count: preview.outside, run });
    return;
  }
  await run(false);
}
