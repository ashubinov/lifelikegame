import { describe, expect, it } from 'vitest';
import { BASE_TOKENS, BUILTIN_THEMES, getBuiltinTheme } from './builtin';
import {
  buildCssVariables,
  cssFontFamily,
  effectiveMotion,
  modeAfterThemeChoice,
  pickEffectiveTheme,
  resolveThemeTokens,
  type AppearanceInput,
} from './resolve';
import type { ThemeDefinition } from './tokens';

const graphite = getBuiltinTheme('graphite')!;
const paper = getBuiltinTheme('paper')!;

const appearance: AppearanceInput = {
  accentOverride: null,
  fontFamily: 'Inter',
  fontSize: 14,
  lineHeight: 1.5,
  density: 'default',
  radiusScale: 1,
  glassOpacity: 0.72,
  glassBlur: 16,
  motion: 'full',
};
const env = { prefersReducedMotion: false };

describe('resolveThemeTokens', () => {
  it('inherits missing tokens from the base theme of the same mode', () => {
    const custom: ThemeDefinition = {
      id: 'custom',
      name: 'Custom',
      mode: 'light',
      tokens: { accent: '#FF0000' },
    };
    const tokens = resolveThemeTokens(custom);
    expect(tokens.accent).toBe('#FF0000');
    expect(tokens.bg).toBe(BASE_TOKENS.light.bg);
    expect(tokens['radius-md']).toBe('10px');
  });

  it('does not mutate the shared base tokens', () => {
    const before = { ...BASE_TOKENS.dark };
    const tokens = resolveThemeTokens({
      id: 'x',
      name: 'x',
      mode: 'dark',
      tokens: { bg: '#123456' },
    });
    tokens.bg = '#000000';
    expect(BASE_TOKENS.dark).toEqual(before);
  });

  it('is complete for every built-in theme', () => {
    for (const theme of BUILTIN_THEMES) {
      expect(Object.values(resolveThemeTokens(theme)).every((v) => v.length > 0)).toBe(true);
    }
  });
});

describe('pickEffectiveTheme', () => {
  const themes = BUILTIN_THEMES;

  it('uses the selected theme when it matches the mode', () => {
    expect(
      pickEffectiveTheme({ themeId: 'ember', mode: 'dark', systemScheme: 'light', themes }).id,
    ).toBe('ember');
    expect(
      pickEffectiveTheme({ themeId: 'paper', mode: 'light', systemScheme: 'dark', themes }).id,
    ).toBe('paper');
  });

  it('falls back to the default theme of the mode when they disagree', () => {
    expect(
      pickEffectiveTheme({ themeId: 'paper', mode: 'dark', systemScheme: 'dark', themes }).id,
    ).toBe('graphite');
    expect(
      pickEffectiveTheme({ themeId: 'ember', mode: 'light', systemScheme: 'dark', themes }).id,
    ).toBe('daylight');
  });

  it('follows the OS scheme in system mode', () => {
    expect(
      pickEffectiveTheme({ themeId: 'ember', mode: 'system', systemScheme: 'dark', themes }).id,
    ).toBe('ember');
    expect(
      pickEffectiveTheme({ themeId: 'ember', mode: 'system', systemScheme: 'light', themes }).id,
    ).toBe('daylight');
    expect(
      pickEffectiveTheme({ themeId: 'paper', mode: 'system', systemScheme: 'dark', themes }).id,
    ).toBe('graphite');
  });

  it('falls back for unknown theme ids', () => {
    expect(
      pickEffectiveTheme({ themeId: 'ghost', mode: 'dark', systemScheme: 'dark', themes }).id,
    ).toBe('graphite');
  });
});

describe('modeAfterThemeChoice', () => {
  it('switches the mode to the chosen theme’s mode', () => {
    expect(modeAfterThemeChoice('dark', paper)).toBe('light');
    expect(modeAfterThemeChoice('light', graphite)).toBe('dark');
    expect(modeAfterThemeChoice('dark', graphite)).toBe('dark');
  });

  it('leaves system mode alone', () => {
    expect(modeAfterThemeChoice('system', paper)).toBe('system');
  });
});

describe('effectiveMotion', () => {
  it('follows the OS in system mode and is explicit otherwise', () => {
    expect(effectiveMotion('system', { prefersReducedMotion: true })).toBe('reduced');
    expect(effectiveMotion('system', { prefersReducedMotion: false })).toBe('full');
    expect(effectiveMotion('full', { prefersReducedMotion: true })).toBe('full');
    expect(effectiveMotion('none', { prefersReducedMotion: false })).toBe('none');
  });
});

describe('buildCssVariables', () => {
  it('emits every token as a --variable plus motion distance', () => {
    const vars = buildCssVariables(graphite, appearance, env);
    expect(vars['--bg']).toBe('#0E0F11');
    expect(vars['--accent']).toBe('#7C8CFF');
    expect(vars['--font-size-base']).toBe('14px');
    expect(vars['--line-height']).toBe('1.5');
    expect(vars['--space-unit']).toBe('4px');
    expect(vars['--glass-opacity']).toBe('0.72');
    expect(vars['--glass-blur']).toBe('16px');
    expect(vars['--motion-fast']).toBe('120ms');
    expect(vars['--motion-distance']).toBe('4px');
    expect(Object.keys(vars).every((k) => k.startsWith('--'))).toBe(true);
  });

  it('applies the accent override to every accent-derived token', () => {
    const vars = buildCssVariables(graphite, { ...appearance, accentOverride: '#ff8800' }, env);
    expect(vars['--accent']).toBe('#FF8800');
    expect(vars['--ring']).toBe('#FF8800');
    expect(vars['--accent-soft']).toBe('rgba(255, 136, 0, 0.14)');
    expect(vars['--xp-bar-from']).toBe('#FF8800');
    expect(vars['--bg']).toBe('#0E0F11'); // untouched
  });

  it('ignores an invalid accent override', () => {
    const vars = buildCssVariables(graphite, { ...appearance, accentOverride: 'red' }, env);
    expect(vars['--accent']).toBe('#7C8CFF');
  });

  it('maps density to the space unit', () => {
    expect(
      buildCssVariables(graphite, { ...appearance, density: 'compact' }, env)['--space-unit'],
    ).toBe('3.5px');
    expect(
      buildCssVariables(graphite, { ...appearance, density: 'comfortable' }, env)['--space-unit'],
    ).toBe('4.5px');
  });

  it('scales corner radii and leaves other values alone', () => {
    const vars = buildCssVariables(graphite, { ...appearance, radiusScale: 1.5 }, env);
    expect(vars['--radius-sm']).toBe('9px');
    expect(vars['--radius-md']).toBe('15px');
    expect(vars['--radius-xl']).toBe('30px');
    const flat = buildCssVariables(graphite, { ...appearance, radiusScale: 0 }, env);
    expect(flat['--radius-lg']).toBe('0px');
  });

  it('uses the user font first, unless it is the bundled Inter', () => {
    const inter = buildCssVariables(graphite, appearance, env)['--font-sans']!;
    expect(inter.startsWith('"Inter Variable"')).toBe(true);
    const custom = buildCssVariables(
      graphite,
      { ...appearance, fontFamily: 'Segoe UI Variable' },
      env,
    )['--font-sans']!;
    expect(custom.startsWith('"Segoe UI Variable", "Inter Variable"')).toBe(true);
  });

  it('reduces motion: short fades, no movement', () => {
    const vars = buildCssVariables(graphite, { ...appearance, motion: 'reduced' }, env);
    expect(vars['--motion-base']).toBe('80ms');
    expect(vars['--motion-distance']).toBe('0px');
  });

  it('removes motion entirely when set to none, and follows the OS in system mode', () => {
    const none = buildCssVariables(graphite, { ...appearance, motion: 'none' }, env);
    expect(none['--motion-fast']).toBe('0ms');
    expect(none['--motion-slow']).toBe('0ms');
    expect(none['--motion-distance']).toBe('0px');

    const system = buildCssVariables(
      graphite,
      { ...appearance, motion: 'system' },
      { prefersReducedMotion: true },
    );
    expect(system['--motion-base']).toBe('80ms');
  });

  it('does not mutate the theme or the base tokens', () => {
    const snapshot = JSON.stringify(graphite);
    buildCssVariables(
      graphite,
      { ...appearance, accentOverride: '#ff0000', radiusScale: 2, motion: 'none' },
      env,
    );
    expect(JSON.stringify(graphite)).toBe(snapshot);
  });
});

describe('cssFontFamily', () => {
  it('quotes plain names', () => {
    expect(cssFontFamily('Segoe UI')).toBe('"Segoe UI"');
  });

  it('strips characters that could break out of the declaration', () => {
    const hostile = cssFontFamily('Evil"; } body { display:none');
    // Exactly one quoted string: no quote, backslash, semicolon or brace can escape it.
    expect(hostile).toBe('"Evil  body  display:none"');
    expect(hostile.slice(1, -1)).not.toMatch(/["\\;{}<>]/);
    expect(cssFontFamily('a\\b')).toBe('"ab"');
    expect(cssFontFamily('line\nbreak')).toBe('"linebreak"');
    expect(cssFontFamily('   ')).toBe('');
  });
});
