/**
 * The user's own themes, kept in memory so the ThemeProvider can pick one synchronously (no flash
 * of the default theme at start). Loaded once in `bootstrap`; the theme editor writes through
 * `actions.ts`, which updates the database and this store together.
 */
import { create } from 'zustand';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import type { ThemeDefinition } from '@/domain/theme/tokens';

interface UserThemesState {
  themes: ThemeDefinition[];
  set: (themes: ThemeDefinition[]) => void;
  upsert: (theme: ThemeDefinition) => void;
  remove: (id: string) => void;
}

export const useUserThemes = create<UserThemesState>()((set) => ({
  themes: [],
  set: (themes) => {
    set({ themes });
  },
  upsert: (theme) => {
    set((state) => {
      const index = state.themes.findIndex((candidate) => candidate.id === theme.id);
      if (index === -1) return { themes: [...state.themes, theme] };
      const next = [...state.themes];
      next[index] = theme;
      return { themes: next };
    });
  },
  remove: (id) => {
    set((state) => ({ themes: state.themes.filter((theme) => theme.id !== id) }));
  },
}));

/** Built-in themes first, then the user's, in creation order. */
export function allThemes(userThemes: readonly ThemeDefinition[]): ThemeDefinition[] {
  return [...BUILTIN_THEMES, ...userThemes];
}

export function useAllThemes(): ThemeDefinition[] {
  const user = useUserThemes((state) => state.themes);
  return allThemes(user);
}

export function findTheme(id: string): ThemeDefinition | undefined {
  return allThemes(useUserThemes.getState().themes).find((theme) => theme.id === id);
}

export function isUserTheme(id: string): boolean {
  return useUserThemes.getState().themes.some((theme) => theme.id === id);
}
