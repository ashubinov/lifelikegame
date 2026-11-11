import { useMemo } from 'react';
import {
  groupColor,
  type GraphGroup,
  type GraphNode,
  type GraphNodeType,
} from '@/domain/notes/graph';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { deriveAccentTokens, isHexColor } from '@/domain/theme/color';
import { groupTint } from '@/domain/theme/graphColors';
import { pickEffectiveTheme, resolveThemeTokens } from '@/domain/theme/resolve';
import type { ThemeMode, TokenKey } from '@/domain/theme/tokens';
import { useSetting, useSystemScheme } from '../settings/hooks';
import type { GraphPalette } from './components/GraphCanvas';

const TYPE_TOKEN: Record<GraphNodeType, TokenKey> = {
  note: 'graph-node-note',
  daily: 'graph-node-daily',
  goal: 'graph-node-goal',
  skill: 'graph-node-skill',
  skill_tree: 'graph-node-skill',
  task: 'graph-node-task',
  tag: 'graph-node-tag',
  attachment: 'graph-node-attachment',
};

/** The surface the graph is drawn on: the Graph page uses `bg`, the local graph `bg-sunken`. */
export type GraphSurface = 'bg' | 'bg-sunken';

export interface GraphTheme {
  palette: GraphPalette;
  mode: ThemeMode;
  colorOf: (node: GraphNode) => string;
  /** Colour of a node type (for the legend). */
  typeColor: (type: GraphNodeType) => string;
  /** The colour a new colour group starts with (`index` = how many groups exist already). */
  groupColorAt: (index: number) => string;
}

/**
 * Graph colours come from the theme tokens (`graph-*`) or, with "colour by groups", from the first
 * matching group.
 *
 * The tokens are computed here from the same settings the ThemeProvider uses, not read back from
 * the DOM: the provider writes the CSS variables in a layout effect, i.e. after this hook has
 * rendered, so a DOM read would return the colours of the previous theme.
 */
export function useGraphTheme(surface: GraphSurface = 'bg'): GraphTheme {
  const themeId = useSetting('appearance.theme_id');
  const modeSetting = useSetting('appearance.mode');
  const accentOverride = useSetting('appearance.accent_override');
  const systemScheme = useSystemScheme();
  const colorBy = useSetting('graph.color_by');
  const groups = useSetting('graph.groups');

  return useMemo(() => {
    const theme = pickEffectiveTheme({
      themeId,
      mode: modeSetting,
      systemScheme,
      themes: BUILTIN_THEMES, // user-made themes join this list in M10, as in the ThemeProvider
    });
    const tokens = resolveThemeTokens(theme);
    if (accentOverride && isHexColor(accentOverride)) {
      Object.assign(tokens, deriveAccentTokens(accentOverride, theme.mode));
    }
    const palette: GraphPalette = {
      edge: tokens['graph-edge'],
      label: tokens['graph-label'],
      text: tokens.text,
      accent: tokens.accent,
      bg: tokens[surface],
      themeKey: `${theme.id}|${tokens.accent}|${surface}`,
    };
    const typeColor = (type: GraphNodeType): string => tokens[TYPE_TOKEN[type]];
    const rules: readonly GraphGroup[] = groups;
    const colorOf = (node: GraphNode): string =>
      (colorBy === 'groups' ? groupColor(node, rules) : null) ?? typeColor(node.type);
    return {
      palette,
      mode: theme.mode,
      colorOf,
      typeColor,
      groupColorAt: (index: number) => groupTint(theme.mode, index),
    };
  }, [themeId, modeSetting, systemScheme, accentOverride, surface, colorBy, groups]);
}
