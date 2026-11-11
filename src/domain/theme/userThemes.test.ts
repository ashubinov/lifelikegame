import { describe, expect, it } from 'vitest';
import { getBuiltinTheme } from './builtin';
import { TOKEN_KEYS, type ThemeDefinition } from './tokens';
import {
  contrastChecks,
  duplicateTheme,
  fallbackThemeId,
  isBuiltinThemeId,
  parseThemeFile,
  themeToFile,
} from './userThemes';

function builtin(id: string): ThemeDefinition {
  const theme = getBuiltinTheme(id);
  if (!theme) throw new Error('missing built-in theme ' + id);
  return theme;
}

const graphite = builtin('graphite');

describe('user themes', () => {
  it('duplicates with every token filled in', () => {
    const copy = duplicateTheme(graphite, 'user-1', 'Моя тема');
    expect(copy).toMatchObject({ id: 'user-1', name: 'Моя тема', mode: 'dark' });
    expect(Object.keys(copy.tokens).sort()).toEqual([...TOKEN_KEYS].sort());
    expect(isBuiltinThemeId('graphite')).toBe(true);
    expect(isBuiltinThemeId('user-1')).toBe(false);
  });

  it('round-trips through the file format and always takes a new id', () => {
    const copy = duplicateTheme(graphite, 'user-1', 'Моя');
    const parsed = parseThemeFile(themeToFile(copy), 'user-2');
    expect(parsed).toEqual({ ok: true, theme: { ...copy, id: 'user-2' } });
    // A bare theme object (design-system JSON) works too, even with a built-in's id.
    const bare = parseThemeFile(JSON.stringify(graphite), 'user-3');
    expect(bare.ok && bare.theme.id).toBe('user-3');
  });

  it('rejects files that are not themes or carry unsafe values', () => {
    expect(parseThemeFile('{', 'x')).toEqual({ ok: false, reason: 'not_json' });
    expect(parseThemeFile('{"format":"other","theme":{}}', 'x')).toEqual({
      ok: false,
      reason: 'not_a_theme',
    });
    const evil = { ...graphite, tokens: { bg: '#000; } body { display:none' } };
    expect(parseThemeFile(JSON.stringify(evil), 'x').ok).toBe(false);
  });

  it('flags low-contrast text and passes the built-in theme', () => {
    expect(contrastChecks(graphite).every((check) => check.passes)).toBe(true);
    const bad = { ...graphite, tokens: { ...graphite.tokens, text: '#151618' } };
    const failing = contrastChecks(bad).filter((check) => !check.passes);
    expect(failing.map((check) => check.id)).toContain('text/bg');
  });

  it('falls back to the default theme of the mode', () => {
    expect(fallbackThemeId('dark')).toBe('graphite');
    expect(fallbackThemeId('light')).toBe('daylight');
  });
});
