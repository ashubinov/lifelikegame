/**
 * The eight built-in themes (docs/03-design-system.md §3). All of them must pass WCAG AA
 * for text; `builtin.test.ts` enforces it.
 *
 * Themes are authored as compact palettes and expanded to a complete token set, so every
 * built-in theme exports as complete JSON. Level-gating of some themes (docs/04 §6) arrives
 * with cosmetics in M5; until then every built-in theme is selectable.
 */
import { deriveAccentTokens, withAlpha } from './color';
import type { ThemeDefinition, ThemeMode, ThemeTokens } from './tokens';

interface Palette {
  mode: ThemeMode;
  bg: string;
  elevated: string;
  overlay: string;
  sunken: string;
  hover: string;
  active: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  accentHover?: string;
  onAccent?: string;
  /** Overrides the derived XP gradient. */
  xp?: readonly [from: string, to: string];
  success: string;
  warning: string;
  danger: string;
  info: string;
  rarity: readonly [
    common: string,
    uncommon: string,
    rare: string,
    epic: string,
    legendary: string,
  ];
  graph: { note: string; goal: string; skill: string; task: string; edge: string; label: string };
}

const SHARED_TOKENS = {
  'radius-sm': '6px',
  'radius-md': '10px',
  'radius-lg': '14px',
  'radius-xl': '20px',
  'glass-opacity': '0.72',
  'glass-blur': '16px',
  'font-sans':
    '"Inter Variable", ui-sans-serif, system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  'font-mono':
    '"JetBrains Mono Variable", ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace',
  'font-size-base': '14px',
  'line-height': '1.5',
  'space-unit': '4px',
  'motion-fast': '120ms',
  'motion-base': '200ms',
  'motion-slow': '320ms',
  ease: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
} as const;

const SHADOWS: Record<ThemeMode, Pick<ThemeTokens, 'shadow-sm' | 'shadow-md' | 'shadow-lg'>> = {
  dark: {
    'shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.35)',
    'shadow-md': '0 6px 20px rgba(0, 0, 0, 0.4)',
    'shadow-lg': '0 16px 48px rgba(0, 0, 0, 0.5)',
  },
  light: {
    'shadow-sm': '0 1px 2px rgba(20, 23, 31, 0.06)',
    'shadow-md': '0 6px 20px rgba(20, 23, 31, 0.1)',
    'shadow-lg': '0 16px 48px rgba(20, 23, 31, 0.14)',
  },
};

function fromPalette(p: Palette): ThemeTokens {
  const accent = deriveAccentTokens(p.accent, p.mode);
  if (p.accentHover) accent['accent-hover'] = p.accentHover;
  if (p.onAccent) accent['text-on-accent'] = p.onAccent;
  if (p.xp) {
    accent['xp-bar-from'] = p.xp[0];
    accent['xp-bar-to'] = p.xp[1];
  }

  return {
    ...SHARED_TOKENS,
    ...SHADOWS[p.mode],
    ...accent,
    bg: p.bg,
    'bg-elevated': p.elevated,
    'bg-overlay': p.overlay,
    'bg-sunken': p.sunken,
    'bg-hover': p.hover,
    'bg-active': p.active,
    border: p.border,
    'border-strong': p.borderStrong,
    text: p.text,
    'text-muted': p.muted,
    'text-faint': p.faint,
    success: p.success,
    warning: p.warning,
    danger: p.danger,
    info: p.info,
    'success-soft': withAlpha(p.success, 0.14),
    'warning-soft': withAlpha(p.warning, 0.14),
    'danger-soft': withAlpha(p.danger, 0.14),
    'info-soft': withAlpha(p.info, 0.14),
    'rarity-common': p.rarity[0],
    'rarity-uncommon': p.rarity[1],
    'rarity-rare': p.rarity[2],
    'rarity-epic': p.rarity[3],
    'rarity-legendary': p.rarity[4],
    'graph-node-note': p.graph.note,
    'graph-node-goal': p.graph.goal,
    'graph-node-skill': p.graph.skill,
    'graph-node-task': p.graph.task,
    'graph-edge': p.graph.edge,
    'graph-label': p.graph.label,
  };
}

const DARK_RARITY = ['#8B93A1', '#5FD39A', '#5AA9FF', '#A98BFF', '#F2B35C'] as const;
const LIGHT_RARITY = ['#5F6675', '#1E7A4C', '#1F5FA8', '#6D4BD1', '#9A5B00'] as const;

const DARK_STATUS = {
  success: '#5FD39A',
  warning: '#F2B35C',
  danger: '#F27A83',
  info: '#6CB6FF',
} as const;
const LIGHT_STATUS = {
  success: '#187A46',
  warning: '#955500',
  danger: '#C0262D',
  info: '#1D5FB0',
} as const;

const DARK_GRAPH = {
  note: '#9AA3B2',
  goal: '#F2B35C',
  skill: '#5FD39A',
  task: '#6CB6FF',
  edge: 'rgba(160, 166, 177, 0.25)',
  label: '#A3A9B4',
} as const;
const LIGHT_GRAPH = {
  note: '#5F6675',
  goal: '#955500',
  skill: '#187A46',
  task: '#1D5FB0',
  edge: 'rgba(90, 96, 112, 0.35)',
  label: '#4F5666',
} as const;

const PALETTES = {
  graphite: {
    mode: 'dark',
    bg: '#0E0F11',
    elevated: '#16181C',
    overlay: '#1C1F24',
    sunken: '#0A0B0D',
    hover: '#1B1E23',
    active: '#23272D',
    border: '#262A31',
    borderStrong: '#363B45',
    text: '#ECEDEF',
    muted: '#A3A9B4',
    faint: '#858C98',
    accent: '#7C8CFF',
    accentHover: '#96A3FF',
    onAccent: '#0B0C14',
    ...DARK_STATUS,
    rarity: DARK_RARITY,
    graph: DARK_GRAPH,
  },
  midnight: {
    mode: 'dark',
    bg: '#0A1020',
    elevated: '#101A2E',
    overlay: '#15213A',
    sunken: '#070C18',
    hover: '#14213A',
    active: '#1B2B4A',
    border: '#1E2C48',
    borderStrong: '#2C3F63',
    text: '#E6EEF9',
    muted: '#9FB0C8',
    faint: '#7F93AF',
    accent: '#3CCFE0',
    accentHover: '#67DCE9',
    onAccent: '#04141A',
    ...DARK_STATUS,
    rarity: DARK_RARITY,
    graph: { ...DARK_GRAPH, note: '#8FA3C0', label: '#9FB0C8' },
  },
  forest: {
    mode: 'dark',
    bg: '#0D1210',
    elevated: '#141B17',
    overlay: '#1A231E',
    sunken: '#090D0B',
    hover: '#19231E',
    active: '#202C26',
    border: '#25312B',
    borderStrong: '#34443B',
    text: '#E8EFEA',
    muted: '#9FB0A5',
    faint: '#7F9487',
    accent: '#6FCF9F',
    accentHover: '#8CDDB5',
    onAccent: '#06130D',
    ...DARK_STATUS,
    rarity: DARK_RARITY,
    graph: { ...DARK_GRAPH, note: '#93A89B', label: '#9FB0A5' },
  },
  ember: {
    mode: 'dark',
    bg: '#121010',
    elevated: '#1A1716',
    overlay: '#211D1B',
    sunken: '#0D0B0B',
    hover: '#201C1A',
    active: '#292422',
    border: '#2D2825',
    borderStrong: '#413A36',
    text: '#F0EBE6',
    muted: '#B0A59C',
    faint: '#91867E',
    accent: '#F2A93B',
    accentHover: '#F7BE63',
    onAccent: '#1A1004',
    ...DARK_STATUS,
    rarity: DARK_RARITY,
    graph: { ...DARK_GRAPH, note: '#A89D94', label: '#B0A59C' },
  },
  mono: {
    mode: 'dark',
    bg: '#0A0A0A',
    elevated: '#141414',
    overlay: '#1A1A1A',
    sunken: '#050505',
    hover: '#1A1A1A',
    active: '#222222',
    border: '#262626',
    borderStrong: '#3A3A3A',
    text: '#F2F2F2',
    muted: '#A8A8A8',
    faint: '#8A8A8A',
    accent: '#FFFFFF',
    accentHover: '#D9D9D9',
    onAccent: '#0A0A0A',
    xp: ['#8A8A8A', '#FFFFFF'],
    ...DARK_STATUS,
    rarity: DARK_RARITY,
    graph: { ...DARK_GRAPH, note: '#A8A8A8', label: '#A8A8A8' },
  },
  paper: {
    mode: 'light',
    bg: '#F6F2EA',
    elevated: '#FFFDF8',
    overlay: '#FFFFFF',
    sunken: '#EDE8DE',
    hover: '#EFEAE0',
    active: '#E6E0D4',
    border: '#DDD6C8',
    borderStrong: '#C7BEAD',
    text: '#1F2430',
    muted: '#555B6B',
    faint: '#5F6575',
    accent: '#2A4B9B',
    accentHover: '#1F3B7E',
    onAccent: '#FFFFFF',
    ...LIGHT_STATUS,
    rarity: LIGHT_RARITY,
    graph: LIGHT_GRAPH,
  },
  daylight: {
    mode: 'light',
    bg: '#F7F8FA',
    elevated: '#FFFFFF',
    overlay: '#FFFFFF',
    sunken: '#EEF0F4',
    hover: '#F0F2F6',
    active: '#E6E9EF',
    border: '#DFE3EA',
    borderStrong: '#C5CBD6',
    text: '#14171F',
    muted: '#4F5666',
    faint: '#626979',
    accent: '#4F46E5',
    accentHover: '#4338CA',
    onAccent: '#FFFFFF',
    ...LIGHT_STATUS,
    rarity: LIGHT_RARITY,
    graph: LIGHT_GRAPH,
  },
  'high-contrast': {
    mode: 'dark',
    bg: '#000000',
    elevated: '#0A0A0A',
    overlay: '#121212',
    sunken: '#000000',
    hover: '#1A1A1A',
    active: '#262626',
    border: '#8A8A8A',
    borderStrong: '#FFFFFF',
    text: '#FFFFFF',
    muted: '#E0E0E0',
    faint: '#C8C8C8',
    accent: '#FFD60A',
    accentHover: '#FFE55C',
    onAccent: '#000000',
    success: '#4DFF9A',
    warning: '#FFB020',
    danger: '#FF6B6B',
    info: '#66C2FF',
    rarity: ['#C8C8C8', '#4DFF9A', '#66C2FF', '#C4A8FF', '#FFD60A'],
    graph: {
      note: '#E0E0E0',
      goal: '#FFD60A',
      skill: '#4DFF9A',
      task: '#66C2FF',
      edge: 'rgba(255, 255, 255, 0.45)',
      label: '#FFFFFF',
    },
  },
} as const satisfies Record<string, Palette>;

export type BuiltinThemeId = keyof typeof PALETTES;

const DISPLAY_NAMES: Record<BuiltinThemeId, string> = {
  graphite: 'Graphite',
  midnight: 'Midnight',
  forest: 'Forest',
  ember: 'Ember',
  mono: 'Mono',
  paper: 'Paper',
  daylight: 'Daylight',
  'high-contrast': 'High contrast',
};

export const BUILTIN_THEMES: readonly ThemeDefinition[] = (
  Object.keys(PALETTES) as BuiltinThemeId[]
).map((id) => ({
  id,
  name: DISPLAY_NAMES[id],
  mode: PALETTES[id].mode,
  tokens: fromPalette(PALETTES[id]),
}));

export const DEFAULT_THEME_ID: BuiltinThemeId = 'graphite';

/** Fallback theme per colour scheme (used for `system` mode and unknown theme ids). */
export const DEFAULT_THEME_BY_MODE: Record<ThemeMode, BuiltinThemeId> = {
  dark: 'graphite',
  light: 'daylight',
};

/** The complete token set every theme of a mode inherits from. */
export const BASE_TOKENS: Record<ThemeMode, ThemeTokens> = {
  dark: fromPalette(PALETTES.graphite),
  light: fromPalette(PALETTES.daylight),
};

export function getBuiltinTheme(id: string): ThemeDefinition | undefined {
  return BUILTIN_THEMES.find((theme) => theme.id === id);
}
