import { create } from 'zustand';
import { defaultSettings, type Settings } from '@/domain/settings/schema';

interface SettingsState {
  settings: Settings;
  /** `true` once the stored settings have been read from the database. */
  loaded: boolean;
  hydrate: (settings: Settings) => void;
  /** Shallow-merges values (used for optimistic updates and rollbacks). */
  patch: (patch: Partial<Settings>) => void;
}

/** In-memory mirror of the `settings` table; the source of truth for the UI. */
export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: defaultSettings(),
  loaded: false,
  hydrate: (settings) => {
    set({ settings, loaded: true });
  },
  patch: (patch) => {
    set((state) => ({ settings: { ...state.settings, ...patch } }));
  },
}));
