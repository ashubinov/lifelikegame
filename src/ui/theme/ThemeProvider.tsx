import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useAppearance, usePrefersReducedMotion, useSystemScheme } from '@/features/settings/hooks';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { buildCssVariables, effectiveMotion, pickEffectiveTheme } from '@/domain/theme/resolve';
import { bus } from '@/services/bus';
import { applyTheme } from './applyTheme';

/**
 * Reads the `appearance.*` settings and writes the resulting CSS variables to the root
 * element (docs/03-design-system.md §9). Changes apply live, with no reload.
 *
 * The write happens in a layout effect, so the correct colours are in place before the
 * browser paints the first frame.
 */
export function ThemeProvider({ children }: { children: ReactNode }): ReactElement {
  const appearance = useAppearance();
  const systemScheme = useSystemScheme();
  const prefersReducedMotion = usePrefersReducedMotion();

  const theme = useMemo(
    () =>
      pickEffectiveTheme({
        themeId: appearance.themeId,
        mode: appearance.mode,
        systemScheme,
        themes: BUILTIN_THEMES, // user-made themes join this list in M10
      }),
    [appearance.themeId, appearance.mode, systemScheme],
  );

  const variables = useMemo(
    () => buildCssVariables(theme, appearance, { prefersReducedMotion }),
    [theme, appearance, prefersReducedMotion],
  );

  const motion = effectiveMotion(appearance.motion, { prefersReducedMotion });

  useLayoutEffect(() => {
    applyTheme(document.documentElement, {
      variables,
      themeId: theme.id,
      mode: theme.mode,
      motion,
    });
  }, [variables, theme.id, theme.mode, motion]);

  // Announce actual theme changes (not the initial apply) to interested services.
  const previousThemeId = useRef<string | null>(null);
  useEffect(() => {
    if (previousThemeId.current !== null && previousThemeId.current !== theme.id) {
      bus.emit({ type: 'theme.changed', themeId: theme.id });
    }
    previousThemeId.current = theme.id;
  }, [theme.id]);

  return <>{children}</>;
}
