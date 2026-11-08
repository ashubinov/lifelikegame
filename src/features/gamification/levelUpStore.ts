import { create } from 'zustand';

export interface LevelUpNotice {
  id: number;
  from: number;
  to: number;
  cosmeticIds: string[];
}

interface LevelUpState {
  /** Level-ups waiting to be shown, oldest first. The head is on screen. */
  queue: LevelUpNotice[];
  push: (notice: Omit<LevelUpNotice, 'id'>) => void;
  /** Dismisses the one on screen and moves to the next. */
  dismiss: () => void;
}

let counter = 0;

export const useLevelUpStore = create<LevelUpState>()((set) => ({
  queue: [],
  push: (notice) => {
    counter += 1;
    set((state) => ({ queue: [...state.queue, { ...notice, id: counter }] }));
  },
  dismiss: () => {
    set((state) => ({ queue: state.queue.slice(1) }));
  },
}));
