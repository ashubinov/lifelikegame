import { create } from 'zustand';

export type BufferStatus = 'loading' | 'ready' | 'missing' | 'error';

/** One open note: its text in the editor and what is known about the file. */
export interface NoteBuffer {
  path: string;
  /** The text in the editor. */
  text: string;
  /** The last text known to match the file on disk. */
  savedText: string;
  /** Modification time of the file when it was loaded or last saved. */
  mtime: number;
  readOnly: boolean;
  status: BufferStatus;
  saving: boolean;
  /** The file changed on disk while there were unsaved edits. */
  conflict: boolean;
  /** The text on disk, kept while `conflict` is set (for "show the difference"). */
  diskText: string | null;
  error: string | null;
}

export function isDirty(buffer: NoteBuffer): boolean {
  return buffer.text !== buffer.savedText;
}

export interface JumpRequest {
  path: string;
  /** A heading to scroll to, or a 1-based line. */
  heading: string | null;
  line: number | null;
  nonce: number;
}

interface NotesUi {
  tabs: string[];
  active: string | null;
  buffers: Record<string, NoteBuffer>;
  /** Folders expanded in the tree. */
  expanded: string[];
  panelOpen: boolean;
  treeQuery: string;
  /** Asks the tree to start renaming this path inline (after "New note"). */
  renaming: string | null;
  jump: JumpRequest | null;
  /** Another screen asks to open a note in the Notes page (handled inside the router). */
  openRequest: { path: string; nonce: number } | null;
  requestOpen: (path: string) => void;
  clearOpenRequest: () => void;
  requestJump: (path: string, heading: string | null, line?: number | null) => void;
  clearJump: () => void;
  setTabs: (tabs: string[], active: string | null) => void;
  patchBuffer: (path: string, patch: Partial<NoteBuffer>) => void;
  putBuffer: (buffer: NoteBuffer) => void;
  dropBuffer: (path: string) => void;
  moveBuffer: (from: string, to: string) => void;
  toggleFolder: (path: string) => void;
  expand: (paths: string[]) => void;
  setPanelOpen: (open: boolean) => void;
  setTreeQuery: (query: string) => void;
  setRenaming: (path: string | null) => void;
}

export const useNotesUi = create<NotesUi>()((set) => ({
  tabs: [],
  active: null,
  buffers: {},
  expanded: [],
  panelOpen: true,
  treeQuery: '',
  renaming: null,
  jump: null,
  openRequest: null,
  requestOpen: (path) => {
    set((state) => ({ openRequest: { path, nonce: (state.openRequest?.nonce ?? 0) + 1 } }));
  },
  clearOpenRequest: () => {
    set({ openRequest: null });
  },
  requestJump: (path, heading, line = null) => {
    set((state) => ({ jump: { path, heading, line, nonce: (state.jump?.nonce ?? 0) + 1 } }));
  },
  clearJump: () => {
    set({ jump: null });
  },
  setTabs: (tabs, active) => {
    set({ tabs, active });
  },
  patchBuffer: (path, patch) => {
    set((state) => {
      const buffer = state.buffers[path];
      return buffer ? { buffers: { ...state.buffers, [path]: { ...buffer, ...patch } } } : state;
    });
  },
  putBuffer: (buffer) => {
    set((state) => ({ buffers: { ...state.buffers, [buffer.path]: buffer } }));
  },
  dropBuffer: (path) => {
    set((state) => {
      const rest = Object.fromEntries(
        Object.entries(state.buffers).filter(([key]) => key !== path),
      );
      return { buffers: rest };
    });
  },
  moveBuffer: (from, to) => {
    set((state) => {
      const buffer = state.buffers[from];
      const buffers = Object.fromEntries(
        Object.entries(state.buffers).filter(([key]) => key !== from),
      );
      if (buffer) buffers[to] = { ...buffer, path: to };
      return {
        buffers,
        tabs: state.tabs.map((tab) => (tab === from ? to : tab)),
        active: state.active === from ? to : state.active,
      };
    });
  },
  toggleFolder: (path) => {
    set((state) => ({
      expanded: state.expanded.includes(path)
        ? state.expanded.filter((p) => p !== path)
        : [...state.expanded, path],
    }));
  },
  expand: (paths) => {
    set((state) => ({ expanded: [...new Set([...state.expanded, ...paths])] }));
  },
  setPanelOpen: (open) => {
    set({ panelOpen: open });
  },
  setTreeQuery: (query) => {
    set({ treeQuery: query });
  },
  setRenaming: (path) => {
    set({ renaming: path });
  },
}));
