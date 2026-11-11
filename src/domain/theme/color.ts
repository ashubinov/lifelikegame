/** Pure colour maths for themes: parsing, WCAG contrast, mixing and accent derivation. */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: string): boolean {
  return HEX_RE.test(value);
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const byte = (value: number): number => clamp(Math.round(value), 0, 255);

export function parseHex(hex: string): Rgb {
  if (!isHexColor(hex)) throw new RangeError(`Not a hex colour: "${hex}"`);
  let digits = hex.slice(1);
  if (digits.length === 3) digits = digits.replace(/./g, '$&$&'); // #fa0 → ffaa00
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
  };
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (v: number): string => byte(v).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/** WCAG 2.x relative luminance (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  const channel = (value: number): number => {
    const s = value / 255;
    return s <= 0.039_28 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two opaque colours (1 … 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Linear mix of two hex colours; `t = 0` is `a`, `t = 1` is `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  const w = clamp(t, 0, 1);
  return toHex({ r: x.r + (y.r - x.r) * w, g: x.g + (y.g - x.g) * w, b: x.b + (y.b - x.b) * w });
}

/**
 * OKLCH → sRGB hex (`l` 0..1, `c` chroma, `h` hue in degrees). OKLCH is perceptually even: colours
 * that share `l` and `c` look equally bright and equally vivid, whatever their hue. Channels that
 * fall outside sRGB are clamped.
 */
export function oklchToHex(l: number, c: number, h: number): string {
  const angle = (h * Math.PI) / 180;
  const a = c * Math.cos(angle);
  const b = c * Math.sin(angle);
  const lc = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const mc = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const sc = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
  const gamma = (linear: number): number => {
    const x = clamp(linear, 0, 1);
    return (x <= 0.003_130_8 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255;
  };
  return toHex({
    r: gamma(4.076_741_662_1 * lc - 3.307_711_591_3 * mc + 0.230_969_929_2 * sc),
    g: gamma(-1.268_438_004_6 * lc + 2.609_757_401_1 * mc - 0.341_319_396_5 * sc),
    b: gamma(-0.004_196_086_3 * lc - 0.703_418_614_7 * mc + 1.707_614_701 * sc),
  });
}

/** `#RRGGBB` + alpha → `rgba(r, g, b, a)`. */
export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = parseHex(hex);
  const a = Number(clamp(alpha, 0, 1).toFixed(3));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const hn = h / 360;
  return { r: hue(hn + 1 / 3) * 255, g: hue(hn) * 255, b: hue(hn - 1 / 3) * 255 };
}

/** Moves HSL lightness by `amount` (−1 … 1), keeping hue and saturation. */
export function shiftLightness(hex: string, amount: number): string {
  const hsl = rgbToHsl(parseHex(hex));
  return toHex(hslToRgb({ ...hsl, l: clamp(hsl.l + amount, 0, 1) }));
}

/** Whichever of `light` / `dark` has the higher contrast on `background`. */
export function readableTextOn(background: string, light = '#FFFFFF', dark = '#0B0C14'): string {
  return contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark;
}

export interface AccentTokens {
  accent: string;
  'accent-hover': string;
  'accent-soft': string;
  'accent-glow': string;
  'text-on-accent': string;
  ring: string;
  'xp-bar-from': string;
  'xp-bar-to': string;
  'xp-glow': string;
}

/**
 * Derives every accent-related token from one colour. Used for built-in themes and for
 * the user's `appearance.accent_override`. Hover moves toward the foreground direction of
 * the mode (lighter on dark, darker on light).
 */
export function deriveAccentTokens(accent: string, mode: 'dark' | 'light'): AccentTokens {
  const base = toHex(parseHex(accent));
  const direction = mode === 'dark' ? 1 : -1;
  return {
    accent: base,
    'accent-hover': shiftLightness(base, 0.08 * direction),
    'accent-soft': withAlpha(base, 0.14),
    'accent-glow': withAlpha(base, 0.35),
    'text-on-accent': readableTextOn(base),
    ring: base,
    'xp-bar-from': base,
    'xp-bar-to': shiftLightness(base, 0.12 * direction),
    'xp-glow': withAlpha(base, 0.45),
  };
}
