/**
 * Turns a theme + the user's appearance settings into the final CSS variables
 * (docs/03-design-system.md §9). Pure: the ThemeProvider only writes the result to
 * `document.documentElement`.
 */
import { BASE_TOKENS, DEFAULT_THEME_BY_MODE, getBuiltinTheme } from './builtin';
import { deriveAccentTokens, isHexColor } from './color';
import type { ThemeDefinition, ThemeMode, ThemeTokens } from './tokens';

export type ColorScheme = ThemeMode;
export type ModeSetting = 'dark' | 'light' | 'system';
export type MotionSetting = 'system' | 'full' | 'reduced' | 'none';
export type EffectiveMotion = 'full' | 'reduced' | 'none';
export type Density = 'compact' | 'default' | 'comfortable';

export interface AppearanceInput {
  accentOverride: string | null;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  density: Density;
  radiusScale: number;
  glassOpacity: number;
  glassBlur: number;
  motion: MotionSetting;
}

export interface ThemeEnvironment {
  /** The OS `prefers-reduced-motion: reduce` flag. */
  prefersReducedMotion: boolean;
}

/** A theme's complete token set: the base of its mode overlaid with its own tokens. */
export function resolveThemeTokens(theme: ThemeDefinition): ThemeTokens {
  // `theme.tokens` comes from validated JSON, so it never holds `undefined` values.
  return Object.assign({ ...BASE_TOKENS[theme.mode] }, theme.tokens);
}

/**
 * Chooses the theme to display.
 *  - `dark` / `light`: the selected theme if it has that mode, else the mode's default theme.
 *  - `system`: the same, using the OS colour scheme.
 */
export function pickEffectiveTheme(args: {
  themeId: string;
  mode: ModeSetting;
  systemScheme: ColorScheme;
  themes: readonly ThemeDefinition[];
}): ThemeDefinition {
  const scheme: ColorScheme = args.mode === 'system' ? args.systemScheme : args.mode;
  const selected = args.themes.find((theme) => theme.id === args.themeId);
  if (selected?.mode === scheme) return selected;
  const fallback = getBuiltinTheme(DEFAULT_THEME_BY_MODE[scheme]);
  if (!fallback) throw new Error(`Missing default theme for "${scheme}"`);
  return fallback;
}

/**
 * Which `appearance.mode` to store after the user picks a theme. Picking a theme of the
 * other colour mode switches the mode with it (so the choice is visible immediately);
 * `system` is left alone because it intentionally follows the OS.
 */
export function modeAfterThemeChoice(current: ModeSetting, chosen: ThemeDefinition): ModeSetting {
  return current === 'system' ? 'system' : chosen.mode;
}

export function effectiveMotion(setting: MotionSetting, env: ThemeEnvironment): EffectiveMotion {
  if (setting === 'system') return env.prefersReducedMotion ? 'reduced' : 'full';
  return setting;
}

const DENSITY_UNIT: Record<Density, string> = {
  compact: '3.5px',
  default: '4px',
  comfortable: '4.5px',
};

/** Multiplies a `px` length; anything else is returned untouched. */
function scalePx(value: string, factor: number): string {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  if (!match) return value;
  return `${Number((Number(match[1]) * factor).toFixed(2))}px`;
}

/** A safe CSS `font-family` entry for a user-chosen font name. */
export function cssFontFamily(name: string): string {
  const cleaned = name.replace(/["\\;{}<>\r\n]/g, '').trim();
  return cleaned ? `"${cleaned}"` : '';
}

function buildFontStack(family: string, themeStack: string): string {
  const quoted = cssFontFamily(family);
  // The bundled Inter is registered as "Inter Variable"; the theme stack already starts with it.
  if (!quoted || family.trim().toLowerCase() === 'inter') return themeStack;
  return `${quoted}, ${themeStack}`;
}

/**
 * The final CSS custom properties (keys include the leading `--`).
 * Order of precedence: base tokens < theme tokens < appearance settings.
 */
export function buildCssVariables(
  theme: ThemeDefinition,
  appearance: AppearanceInput,
  env: ThemeEnvironment,
): Record<string, string> {
  const tokens = resolveThemeTokens(theme);

  if (appearance.accentOverride && isHexColor(appearance.accentOverride)) {
    Object.assign(tokens, deriveAccentTokens(appearance.accentOverride, theme.mode));
  }

  tokens['font-sans'] = buildFontStack(appearance.fontFamily, tokens['font-sans']);
  tokens['font-size-base'] = `${appearance.fontSize}px`;
  tokens['line-height'] = String(appearance.lineHeight);
  tokens['space-unit'] = DENSITY_UNIT[appearance.density];
  tokens['glass-opacity'] = String(appearance.glassOpacity);
  tokens['glass-blur'] = `${appearance.glassBlur}px`;

  for (const key of ['radius-sm', 'radius-md', 'radius-lg', 'radius-xl'] as const) {
    tokens[key] = scalePx(tokens[key], appearance.radiusScale);
  }

  const motion = effectiveMotion(appearance.motion, env);
  let distance = '4px';
  if (motion === 'reduced') {
    // Keep brief fades, drop movement.
    for (const key of ['motion-fast', 'motion-base', 'motion-slow'] as const) tokens[key] = '80ms';
    distance = '0px';
  } else if (motion === 'none') {
    for (const key of ['motion-fast', 'motion-base', 'motion-slow'] as const) tokens[key] = '0ms';
    distance = '0px';
  }

  const variables: Record<string, string> = { '--motion-distance': distance };
  for (const [key, value] of Object.entries(tokens)) variables[`--${key}`] = value;
  return variables;
}
