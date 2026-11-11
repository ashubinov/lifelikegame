/**
 * Colours of the note graph (docs/03-design-system.md §2 "Graph").
 *
 * The graph is quiet by default: notes are a neutral grey taken from the theme's own text colour,
 * and the app's entities (goals, skills, tasks, tags) are muted tints that share one lightness and
 * one chroma, so only the hue tells them apart and none of them shouts. Everything is derived from
 * the theme's surface and text colours, so each theme gets its own shade without hand-picked values.
 */
import { mixHex, oklchToHex } from './color';
import type { ThemeMode } from './tokens';

export interface GraphColors {
  note: string;
  daily: string;
  goal: string;
  skill: string;
  task: string;
  tag: string;
  attachment: string;
  edge: string;
  label: string;
}

/** Lightness and chroma shared by every tinted node of a mode. */
const TONE: Record<ThemeMode, { l: number; c: number }> = {
  dark: { l: 0.78, c: 0.09 },
  light: { l: 0.55, c: 0.1 },
};

/** Hues (OKLCH degrees) of the entity types. */
export const GRAPH_HUES = { goal: 75, skill: 160, task: 240, tag: 310 } as const;

/** Hues handed out to new colour groups, in order. */
export const GROUP_HUES = [75, 160, 240, 310, 20, 200] as const;

/** A tint of the graph's shared tone at `hue`. */
export function graphTint(mode: ThemeMode, hue: number): string {
  const tone = TONE[mode];
  return oklchToHex(tone.l, tone.c, hue);
}

/** The default colour of the `index`-th colour group (cycles through `GROUP_HUES`). */
export function groupTint(mode: ThemeMode, index: number): string {
  const hue = GROUP_HUES[((index % GROUP_HUES.length) + GROUP_HUES.length) % GROUP_HUES.length];
  return graphTint(mode, hue ?? GROUP_HUES[0]);
}

/**
 * How far each neutral colour is pulled from the text colour towards the background. Light themes
 * mix less: a grey on a light surface loses contrast faster.
 */
const NEUTRAL_MIX: Record<
  ThemeMode,
  { note: number; daily: number; attachment: number; edge: number }
> = {
  dark: { note: 0.2, daily: 0.4, attachment: 0.3, edge: 0.72 },
  light: { note: 0.05, daily: 0.22, attachment: 0.12, edge: 0.7 },
};

export function deriveGraphColors(base: {
  mode: ThemeMode;
  bg: string;
  muted: string;
  faint: string;
}): GraphColors {
  const { mode, bg, muted, faint } = base;
  const mix = NEUTRAL_MIX[mode];
  return {
    note: mixHex(muted, bg, mix.note),
    daily: mixHex(muted, bg, mix.daily),
    goal: graphTint(mode, GRAPH_HUES.goal),
    skill: graphTint(mode, GRAPH_HUES.skill),
    task: graphTint(mode, GRAPH_HUES.task),
    tag: graphTint(mode, GRAPH_HUES.tag),
    attachment: mixHex(faint, bg, mix.attachment),
    // Opaque on purpose: translucent edges add up to bright blots where many of them cross.
    edge: mixHex(muted, bg, mix.edge),
    label: muted,
  };
}
