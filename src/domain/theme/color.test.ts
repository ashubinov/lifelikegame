import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  deriveAccentTokens,
  isHexColor,
  mixHex,
  parseHex,
  readableTextOn,
  relativeLuminance,
  shiftLightness,
  toHex,
  withAlpha,
} from './color';

describe('hex parsing', () => {
  it('parses 6- and 3-digit hex, any case', () => {
    expect(parseHex('#7C8CFF')).toEqual({ r: 124, g: 140, b: 255 });
    expect(parseHex('#7c8cff')).toEqual({ r: 124, g: 140, b: 255 });
    expect(parseHex('#fa0')).toEqual({ r: 255, g: 170, b: 0 });
  });

  it('round-trips through toHex (upper case)', () => {
    expect(toHex(parseHex('#0e0f11'))).toBe('#0E0F11');
  });

  it('clamps and rounds channel values when serialising', () => {
    expect(toHex({ r: -5, g: 300, b: 127.6 })).toBe('#00FF80');
  });

  it('validates hex strings', () => {
    for (const ok of ['#fff', '#FFFFFF', '#0a0B0c']) expect(isHexColor(ok)).toBe(true);
    for (const bad of ['fff', '#ffff', '#gggggg', 'rgb(0,0,0)', '', '#12345']) {
      expect(isHexColor(bad)).toBe(false);
    }
    expect(() => parseHex('red')).toThrow(RangeError);
  });
});

describe('WCAG contrast', () => {
  it('knows the extremes', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });

  it('is symmetric', () => {
    expect(contrastRatio('#7C8CFF', '#0E0F11')).toBeCloseTo(
      contrastRatio('#0E0F11', '#7C8CFF'),
      10,
    );
  });

  it('matches known reference values', () => {
    // #767676 on white is the classic "just passes AA" grey (4.54:1).
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeLessThan(4.5);
  });
});

describe('mixing and alpha', () => {
  it('mixes linearly', () => {
    expect(mixHex('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mixHex('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixHex('#000000', '#FFFFFF', 7)).toBe('#FFFFFF'); // clamped
  });

  it('formats rgba with a trimmed alpha', () => {
    expect(withAlpha('#7C8CFF', 0.14)).toBe('rgba(124, 140, 255, 0.14)');
    expect(withAlpha('#000000', 2)).toBe('rgba(0, 0, 0, 1)');
    expect(withAlpha('#000000', -1)).toBe('rgba(0, 0, 0, 0)');
  });
});

describe('lightness shifting', () => {
  it('lightens and darkens while keeping greys grey', () => {
    // #808080 is 128/255 lightness; ±0.2 is exactly ±51 channel steps.
    expect(shiftLightness('#808080', 0.2)).toBe('#B3B3B3');
    expect(shiftLightness('#808080', -0.2)).toBe('#4D4D4D');
  });

  it('clamps at black and white', () => {
    expect(shiftLightness('#FFFFFF', 0.5)).toBe('#FFFFFF');
    expect(shiftLightness('#000000', -0.5)).toBe('#000000');
  });

  it('keeps the hue of a saturated colour roughly intact', () => {
    const lighter = parseHex(shiftLightness('#2A4B9B', 0.1));
    expect(lighter.b).toBeGreaterThan(lighter.r); // still blue
    expect(relativeLuminance(shiftLightness('#2A4B9B', 0.1))).toBeGreaterThan(
      relativeLuminance('#2A4B9B'),
    );
  });
});

describe('readableTextOn', () => {
  it('picks dark text on light backgrounds and light text on dark ones', () => {
    expect(readableTextOn('#FFFFFF')).toBe('#0B0C14');
    expect(readableTextOn('#FFD60A')).toBe('#0B0C14');
    expect(readableTextOn('#101010')).toBe('#FFFFFF');
    expect(readableTextOn('#2A4B9B')).toBe('#FFFFFF');
  });
});

describe('deriveAccentTokens', () => {
  it('derives a full, consistent accent set', () => {
    const tokens = deriveAccentTokens('#7c8cff', 'dark');
    expect(tokens.accent).toBe('#7C8CFF');
    expect(tokens.ring).toBe('#7C8CFF');
    expect(tokens['xp-bar-from']).toBe('#7C8CFF');
    expect(tokens['accent-soft']).toBe('rgba(124, 140, 255, 0.14)');
    expect(tokens['accent-glow']).toBe('rgba(124, 140, 255, 0.35)');
    expect(tokens['xp-glow']).toBe('rgba(124, 140, 255, 0.45)');
    expect(contrastRatio(tokens['text-on-accent'], tokens.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('hovers lighter on dark themes and darker on light themes', () => {
    const dark = deriveAccentTokens('#4F46E5', 'dark');
    const light = deriveAccentTokens('#4F46E5', 'light');
    expect(relativeLuminance(dark['accent-hover'])).toBeGreaterThan(relativeLuminance('#4F46E5'));
    expect(relativeLuminance(light['accent-hover'])).toBeLessThan(relativeLuminance('#4F46E5'));
  });
});
