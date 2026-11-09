import { create } from 'zustand';

interface DashboardUiState {
  /** The "edit layout" mode: widgets can be dragged, resized and removed. Session-only. */
  editing: boolean;
  drawerOpen: boolean;
  setEditing: (editing: boolean) => void;
  setDrawerOpen: (open: boolean) => void;
}

export const useDashboardUi = create<DashboardUiState>()((set) => ({
  editing: false,
  drawerOpen: false,
  setEditing: (editing) => {
    // Leaving the edit mode also closes the library.
    set(editing ? { editing } : { editing, drawerOpen: false });
  },
  setDrawerOpen: (drawerOpen) => {
    set({ drawerOpen });
  },
}));
