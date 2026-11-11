import { create } from 'zustand';

/** UI state of focus mode that is not persisted. */
interface FocusModeState {
  /** The dimming overlay that leaves only the task and the timer. */
  overlayOpen: boolean;
  /** The task of the last session, so "another session" after a break continues it. */
  lastTaskId: string | null;
  setOverlay: (open: boolean) => void;
  setLastTask: (taskId: string | null) => void;
}

export const useFocusMode = create<FocusModeState>()((set) => ({
  overlayOpen: false,
  lastTaskId: null,
  setOverlay: (open) => {
    set({ overlayOpen: open });
  },
  setLastTask: (taskId) => {
    set({ lastTaskId: taskId });
  },
}));
