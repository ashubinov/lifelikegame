import { describe, expect, it } from 'vitest';
import { contrastRatio, isHexColor, oklchToHex, relativeLuminance } from './color';
import { deriveGraphColors, GRAPH_HUES, graphTint, GROUP_HUES, groupTint } from './graphColors';

describe('oklchToHex', () => {
  it('converts the reference points of the OKLab paper', () => {
    expect(oklchToHex(1, 0, 0)).toBe('#FFFFFF');
    expect(oklchToHex(0, 0, 0)).toBe('#000000');
    expect(oklchToHex(0.627_96, 0.257_68, 29.234)).toBe('#FF0000');
    expect(oklchToHex(0.452_01, 0.313_21, 264.052)).toBe('#0000FF');
  });

  it('gives greys for zero chroma and clamps colours outside sRGB', () => {
    const grey = oklchToHex(0.6, 0, 123);
    expect(grey.slice(1, 3)).toBe(grey.slice(3, 5));
    expect(grey.slice(3, 5)).toBe(grey.slice(5, 7));
    expect(isHexColor(oklchToHex(0.9, 0.4, 140))).toBe(true);
  });
});

describe('graph colours', () => {
  const dark = { mode: 'dark', bg: '#0E0F11', muted: '#A3A9B4', faint: '#858C98' } as const;
  const light = { mode: 'light', bg: '#F7F8FA', muted: '#4F5666', faint: '#626979' } as const;

  it('derives opaque hex colours for every part of the graph', () => {
    for (const base of [dark, light]) {
      const colors: Record<string, string> = { ...deriveGraphColors(base) };
      for (const value of Object.values(colors)) expect(isHexColor(value)).toBe(true);
    }
  });

  it('gives the tinted node types one brightness, so only the hue differs', () => {
    for (const mode of ['dark', 'light'] as const) {
      const tints = Object.values(GRAPH_HUES).map((hue) => graphTint(mode, hue));
      expect(new Set(tints).size).toBe(tints.length);
      const luminance = tints.map(relativeLuminance);
      // Equal OKLCH lightness keeps WCAG luminance within a narrow band.
      expect(Math.max(...luminance) / Math.min(...luminance)).toBeLessThan(1.35);
    }
  });

  it('takes the neutral colours from the theme text colour', () => {
    const colors = deriveGraphColors(dark);
    expect(colors.label).toBe(dark.muted);
    // note → daily → edge fade step by step into the background.
    const onBg = (color: string): number => contrastRatio(color, dark.bg);
    expect(onBg(colors.note)).toBeGreaterThan(onBg(colors.daily));
    expect(onBg(colors.daily)).toBeGreaterThan(onBg(colors.edge));
  });

  it('cycles group colours through the hue list', () => {
    expect(groupTint('dark', 0)).toBe(graphTint('dark', GROUP_HUES[0]));
    expect(groupTint('dark', GROUP_HUES.length)).toBe(groupTint('dark', 0));
    expect(groupTint('light', 1)).not.toBe(groupTint('dark', 1));
    expect(new Set(GROUP_HUES.map((_, i) => groupTint('dark', i))).size).toBe(GROUP_HUES.length);
  });
});
