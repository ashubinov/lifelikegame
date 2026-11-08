import { create } from 'zustand';
import { DEFAULT_GOAL_FILTER, type GoalFilter } from '@/domain/goals/filter';

/** Presets for the "new goal" dialog (a sub-goal pre-fills its parent). */
export interface GoalFormPreset {
  parentGoalId?: string | null;
  areaId?: string | null;
}

interface GoalsUiState {
  /** Session-only filter of the Goals page (the view, grouping and sort are settings). */
  filter: GoalFilter;
  setFilter: (patch: Partial<GoalFilter>) => void;
  resetFilter: () => void;
  /** The "new goal" dialog; `null` = closed. */
  form: GoalFormPreset | null;
  openForm: (preset?: GoalFormPreset) => void;
  closeForm: () => void;
  areasOpen: boolean;
  setAreasOpen: (open: boolean) => void;
}

export const useGoalsUi = create<GoalsUiState>()((set) => ({
  filter: DEFAULT_GOAL_FILTER,
  setFilter: (patch) => {
    set((state) => ({ filter: { ...state.filter, ...patch } }));
  },
  resetFilter: () => {
    set({ filter: DEFAULT_GOAL_FILTER });
  },
  form: null,
  openForm: (preset = {}) => {
    set({ form: preset });
  },
  closeForm: () => {
    set({ form: null });
  },
  areasOpen: false,
  setAreasOpen: (open) => {
    set({ areasOpen: open });
  },
}));
