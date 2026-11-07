import { useCallback, useEffect, useMemo, useState } from 'react';
import { defaultSetting, type SettingKey, type SettingValue } from '@/domain/settings/schema';
import type { AppearanceInput, ColorScheme } from '@/domain/theme/resolve';
import { resetSetting, setSetting } from './actions';
import { useSettingsStore } from './store';

/** Live value of one setting. Re-renders only when that key changes. */
export function useSetting<K extends SettingKey>(key: K): SettingValue<K> {
  return useSettingsStore((state) => state.settings[key]);
}

export interface SettingBinding<K extends SettingKey> {
  value: SettingValue<K>;
  isDefault: boolean;
  set: (value: SettingValue<K>) => Promise<void>;
  reset: () => Promise<void>;
}

/** Value + setter + reset for one setting (used by settings rows). */
export function useSettingBinding<K extends SettingKey>(key: K): SettingBinding<K> {
  const value = useSetting(key);
  const isDefault = useMemo(
    () => JSON.stringify(value) === JSON.stringify(defaultSetting(key)),
    [key, value],
  );
  const set = useCallback((next: SettingValue<K>) => setSetting(key, next), [key]);
  const reset = useCallback(() => resetSetting(key), [key]);
  return { value, isDefault, set, reset };
}

/** The `appearance.*` settings the ThemeProvider needs, as one stable object. */
export function useAppearance(): AppearanceInput & {
  themeId: string;
  mode: 'dark' | 'light' | 'system';
} {
  const themeId = useSetting('appearance.theme_id');
  const mode = useSetting('appearance.mode');
  const accentOverride = useSetting('appearance.accent_override');
  const fontFamily = useSetting('appearance.font_family');
  const fontSize = useSetting('appearance.font_size');
  const lineHeight = useSetting('appearance.line_height');
  const density = useSetting('appearance.density');
  const radiusScale = useSetting('appearance.radius_scale');
  const glassOpacity = useSetting('appearance.glass_opacity');
  const glassBlur = useSetting('appearance.glass_blur');
  const motion = useSetting('appearance.motion');
  return useMemo(
    () => ({
      themeId,
      mode,
      accentOverride,
      fontFamily,
      fontSize,
      lineHeight,
      density,
      radiusScale,
      glassOpacity,
      glassBlur,
      motion,
    }),
    [
      themeId,
      mode,
      accentOverride,
      fontFamily,
      fontSize,
      lineHeight,
      density,
      radiusScale,
      glassOpacity,
      glassBlur,
      motion,
    ],
  );
}

/** Subscribes to a media query. Falls back to `initial` where `matchMedia` is missing (tests). */
function useMediaQuery(query: string, initial: boolean): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : initial,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    const onChange = (): void => {
      setMatches(list.matches);
    };
    onChange();
    list.addEventListener('change', onChange);
    return () => {
      list.removeEventListener('change', onChange);
    };
  }, [query]);
  return matches;
}

/** The OS light/dark preference. */
export function useSystemScheme(): ColorScheme {
  return useMediaQuery('(prefers-color-scheme: light)', false) ? 'light' : 'dark';
}

/** The OS "reduce motion" preference. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)', false);
}
