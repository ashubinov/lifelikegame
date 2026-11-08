import { create } from 'zustand';

export interface GoalCompletionNotice {
  id: number;
  goalId: string;
  title: string;
  daysTaken: number;
  tasksDone: number;
  xp: number;
}

interface CompletionState {
  /** Completions waiting to be shown, oldest first. The head is on screen. */
  queue: GoalCompletionNotice[];
  push: (notice: Omit<GoalCompletionNotice, 'id'>) => void;
  /** Dismisses the one on screen and moves to the next. */
  dismiss: () => void;
}

let counter = 0;

export const useCompletionStore = create<CompletionState>()((set) => ({
  queue: [],
  push: (notice) => {
    counter += 1;
    set((state) => ({ queue: [...state.queue, { ...notice, id: counter }] }));
  },
  dismiss: () => {
    set((state) => ({ queue: state.queue.slice(1) }));
  },
}));
