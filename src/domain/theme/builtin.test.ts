import { describe, expect, it } from 'vitest';
import {
  BASE_TOKENS,
  BUILTIN_THEMES,
  DEFAULT_THEME_BY_MODE,
  DEFAULT_THEME_ID,
  getBuiltinTheme,
} from './builtin';
import { contrastRatio, isHexColor } from './color';
import { resolveThemeTokens } from './resolve';
import { themeDefinitionSchema, themeTokensSchema, TOKEN_KEYS, type TokenKey } from './tokens';

const AA = 4.5;
const NON_TEXT = 3;

describe('built-in themes: structure', () => {
  it('ships exactly the eight documented themes with the documented modes', () => {
    expect(BUILTIN_THEMES.map((t) => [t.id, t.mode])).toEqual([
      ['graphite', 'dark'],
      ['midnight', 'dark'],
      ['forest', 'dark'],
      ['ember', 'dark'],
      ['mono', 'dark'],
      ['paper', 'light'],
      ['daylight', 'light'],
      ['high-contrast', 'dark'],
    ]);
  });

  it('defaults to graphite (dark) and daylight (light)', () => {
    expect(DEFAULT_THEME_ID).toBe('graphite');
    expect(DEFAULT_THEME_BY_MODE).toEqual({ dark: 'graphite', light: 'daylight' });
    expect(getBuiltinTheme('graphite')?.tokens.bg).toBe('#0E0F11');
    expect(getBuiltinTheme('graphite')?.tokens['bg-elevated']).toBe('#16181C');
    expect(getBuiltinTheme('graphite')?.tokens.accent).toBe('#7C8CFF');
  });

  it('has unique ids and valid definitions', () => {
    expect(new Set(BUILTIN_THEMES.map((t) => t.id)).size).toBe(BUILTIN_THEMES.length);
    for (const theme of BUILTIN_THEMES)
      expect(() => themeDefinitionSchema.parse(theme)).not.toThrow();
  });

  it.each(BUILTIN_THEMES.map((t) => [t.id, t] as const))('%s defines every token', (_id, theme) => {
    const keys = Object.keys(theme.tokens).sort();
    expect(keys).toEqual([...TOKEN_KEYS].sort());
    expect(() => themeTokensSchema.parse(theme.tokens)).not.toThrow();
  });

  it('exposes complete base token sets for both modes', () => {
    for (const mode of ['dark', 'light'] as const) {
      expect(Object.keys(BASE_TOKENS[mode]).sort()).toEqual([...TOKEN_KEYS].sort());
    }
  });

  it('returns undefined for an unknown id', () => {
    expect(getBuiltinTheme('nope')).toBeUndefined();
  });
});

describe('built-in themes: WCAG AA contrast', () => {
  const surfaces: TokenKey[] = ['bg', 'bg-elevated', 'bg-overlay', 'bg-sunken'];

  function failures(themeId: string): string[] {
    const theme = getBuiltinTheme(themeId);
    if (!theme) throw new Error(`no theme ${themeId}`);
    const t = resolveThemeTokens(theme);
    const out: string[] = [];
    const check = (fg: TokenKey, bg: TokenKey, min: number): void => {
      const fgValue = t[fg];
      const bgValue = t[bg];
      if (!isHexColor(fgValue) || !isHexColor(bgValue)) {
        out.push(`${fg}/${bg}: expected opaque hex colours`);
        return;
      }
      const ratio = contrastRatio(fgValue, bgValue);
      if (ratio < min)
        out.push(`${fg} ${fgValue} on ${bg} ${bgValue} = ${ratio.toFixed(2)} (< ${min})`);
    };

    // Body text, secondary text and hints on every surface.
    for (const fg of ['text', 'text-muted', 'text-faint'] as const) {
      for (const bg of surfaces) check(fg, bg, AA);
    }
    // Interactive surfaces (hover/pressed) carry primary and secondary text.
    for (const fg of ['text', 'text-muted'] as const) {
      for (const bg of ['bg-hover', 'bg-active'] as const) check(fg, bg, AA);
    }
    // Text on the accent colour, in rest and hover states.
    check('text-on-accent', 'accent', AA);
    check('text-on-accent', 'accent-hover', AA);
    // Accent used as link / label text.
    for (const bg of ['bg', 'bg-elevated'] as const) {
      check('accent', bg, AA);
      check('accent-hover', bg, AA);
    }
    // Status colours are used as text ("overdue" in red, success labels, …).
    for (const fg of ['success', 'warning', 'danger', 'info'] as const) {
      for (const bg of ['bg', 'bg-elevated', 'bg-overlay'] as const) check(fg, bg, AA);
    }
    // Non-text UI: focus ring and rarity accents.
    check('ring', 'bg', NON_TEXT);
    for (const fg of [
      'rarity-common',
      'rarity-uncommon',
      'rarity-rare',
      'rarity-epic',
      'rarity-legendary',
    ] as const) {
      check(fg, 'bg-elevated', NON_TEXT);
    }
    // The note graph: labels are text, nodes are non-text marks, on both graph surfaces
    // (the Graph page sits on `bg`, the local graph on `bg-sunken`).
    for (const bg of ['bg', 'bg-sunken'] as const) {
      check('graph-label', bg, AA);
      for (const fg of [
        'graph-node-note',
        'graph-node-daily',
        'graph-node-goal',
        'graph-node-skill',
        'graph-node-task',
        'graph-node-tag',
        'graph-node-attachment',
      ] as const) {
        check(fg, bg, NON_TEXT);
      }
    }
    return out;
  }

  it.each(BUILTIN_THEMES.map((t) => t.id))('%s passes AA for all text pairs', (id) => {
    expect(failures(id)).toEqual([]);
  });

  it('high-contrast goes beyond AA (AAA) for body text and strong borders', () => {
    const t = resolveThemeTokens(getBuiltinTheme('high-contrast')!);
    expect(contrastRatio(t.text, t.bg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t['text-muted'], t.bg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t['border-strong'], t.bg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.border, t.bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('keeps the graph quiet: opaque edges fainter than any node, notes stronger than dailies', () => {
    for (const theme of BUILTIN_THEMES) {
      const t = resolveThemeTokens(theme);
      expect(isHexColor(t['graph-edge'])).toBe(true);
      const edge = contrastRatio(t['graph-edge'], t.bg);
      for (const key of ['graph-node-note', 'graph-node-daily', 'graph-node-attachment'] as const) {
        expect(contrastRatio(t[key], t.bg)).toBeGreaterThan(edge);
      }
      expect(contrastRatio(t['graph-node-note'], t.bg)).toBeGreaterThan(
        contrastRatio(t['graph-node-daily'], t.bg),
      );
    }
  });

  it('keeps hierarchy readable: text is stronger than muted, muted stronger than faint', () => {
    for (const theme of BUILTIN_THEMES) {
      const t = resolveThemeTokens(theme);
      expect(contrastRatio(t.text, t.bg)).toBeGreaterThan(contrastRatio(t['text-muted'], t.bg));
      expect(contrastRatio(t['text-muted'], t.bg)).toBeGreaterThan(
        contrastRatio(t['text-faint'], t.bg),
      );
    }
  });
});
