import { create } from 'zustand';

/** What the habit dialog was opened for. */
export type HabitFormTarget =
  { mode: 'create'; goalId?: string | null } | { mode: 'edit'; habitId: string };

interface HabitsUiState {
  /** The create / edit dialog; `null` = closed. */
  form: HabitFormTarget | null;
  openCreate: (goalId?: string | null) => void;
  openEdit: (habitId: string) => void;
  closeForm: () => void;
  /** Session-only: whether the archive section of the habits page is expanded. */
  showArchived: boolean;
  toggleArchived: () => void;
  /** The "log a day" dialog of a habit's page; `null` = closed. */
  logDialog: { habitId: string; date: string } | null;
  openLogDialog: (habitId: string, date: string) => void;
  closeLogDialog: () => void;
}

export const useHabitsUi = create<HabitsUiState>()((set) => ({
  form: null,
  openCreate: (goalId = null) => {
    set({ form: { mode: 'create', goalId } });
  },
  openEdit: (habitId) => {
    set({ form: { mode: 'edit', habitId } });
  },
  closeForm: () => {
    set({ form: null });
  },
  showArchived: false,
  toggleArchived: () => {
    set((state) => ({ showArchived: !state.showArchived }));
  },
  logDialog: null,
  openLogDialog: (habitId, date) => {
    set({ logDialog: { habitId, date } });
  },
  closeLogDialog: () => {
    set({ logDialog: null });
  },
}));
