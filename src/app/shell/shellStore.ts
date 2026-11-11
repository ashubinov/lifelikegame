import { create } from 'zustand';

interface ShellState {
  /** AI / details panel on the right (Ctrl+J). Session state, not persisted. */
  rightPanelOpen: boolean;
  paletteOpen: boolean;
  /** The hotkeys cheat sheet (?). */
  cheatSheetOpen: boolean;
  setCheatSheetOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  toggleRightPanel: () => void;
  setPaletteOpen: (open: boolean) => void;
  togglePalette: () => void;
}

export const useShellStore = create<ShellState>()((set) => ({
  rightPanelOpen: false,
  paletteOpen: false,
  cheatSheetOpen: false,
  setCheatSheetOpen: (open) => {
    set({ cheatSheetOpen: open });
  },
  setRightPanelOpen: (open) => {
    set({ rightPanelOpen: open });
  },
  toggleRightPanel: () => {
    set((state) => ({ rightPanelOpen: !state.rightPanelOpen }));
  },
  setPaletteOpen: (open) => {
    set({ paletteOpen: open });
  },
  togglePalette: () => {
    set((state) => ({ paletteOpen: !state.paletteOpen }));
  },
}));
