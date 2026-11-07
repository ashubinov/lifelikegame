import type { EffectiveMotion } from '@/domain/theme/resolve';
import type { ThemeMode } from '@/domain/theme/tokens';

export interface AppliedTheme {
  variables: Record<string, string>;
  themeId: string;
  mode: ThemeMode;
  motion: EffectiveMotion;
}

/**
 * Writes theme variables and state attributes to the root element. Pure DOM work (no
 * React), so it is easy to test and can run before the first render.
 */
export function applyTheme(root: HTMLElement, applied: AppliedTheme): void {
  for (const [name, value] of Object.entries(applied.variables)) {
    root.style.setProperty(name, value);
  }
  root.dataset.theme = applied.themeId;
  root.dataset.mode = applied.mode;
  root.dataset.motion = applied.motion;
  // Native widgets (scrollbars, form controls, the text-selection UI) follow the mode.
  root.style.colorScheme = applied.mode;
}
