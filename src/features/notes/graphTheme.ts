import { useMemo } from 'react';
import {
  groupColor,
  type GraphGroup,
  type GraphNode,
  type GraphNodeType,
} from '@/domain/notes/graph';
import { useSetting } from '../settings/hooks';
import type { GraphPalette } from './components/GraphCanvas';

function token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  return value === '' ? fallback : value;
}

const TYPE_TOKEN: Record<GraphNodeType, string> = {
  note: 'graph-node-note',
  daily: 'text-muted',
  goal: 'graph-node-goal',
  skill: 'graph-node-skill',
  skill_tree: 'graph-node-skill',
  task: 'graph-node-task',
  tag: 'text-faint',
  attachment: 'text-faint',
};

export interface GraphTheme {
  palette: GraphPalette;
  colorOf: (node: GraphNode) => string;
  /** Colour of a node type (for the legend). */
  typeColor: (type: GraphNodeType) => string;
}

/**
 * Graph colours come from the theme tokens (`--graph-node-*`) or, with "colour by groups", from
 * the first matching group. Recomputed when the theme changes.
 */
export function useGraphTheme(): GraphTheme {
  const themeId = useSetting('appearance.theme_id');
  const mode = useSetting('appearance.mode');
  const accent = useSetting('appearance.accent_override');
  const colorBy = useSetting('graph.color_by');
  const groups = useSetting('graph.groups');
  const themeKey = `${themeId}|${mode}|${accent ?? ''}`;

  return useMemo(() => {
    // `themeKey` makes this re-run when the theme changes; the colours are read from the DOM.
    const palette: GraphPalette = {
      edge: token('graph-edge', '#3a3f4a'),
      label: token('graph-label', '#c9ccd3'),
      bg: token('bg', '#0e0f11'),
      dim: token('border', '#2a2d34'),
      themeKey,
    };
    const typeColor = (type: GraphNodeType): string => token(TYPE_TOKEN[type], '#8a94a6');
    const rules: readonly GraphGroup[] = groups;
    const colorOf = (node: GraphNode): string =>
      (colorBy === 'groups' ? groupColor(node, rules) : null) ?? typeColor(node.type);
    return { palette, colorOf, typeColor };
  }, [themeKey, colorBy, groups]);
}
