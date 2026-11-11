/**
 * The "environment" behind the app (docs/03-design-system.md §8). Pure geometry and CSS: the
 * renderer in `src/ui/theme/AppBackground.tsx` only draws what these functions return, so the
 * motion is deterministic for a given time and testable.
 */
import type { Settings } from '../settings/schema';

export type BackgroundSetting = Settings['appearance.background'];
export type BackgroundType = BackgroundSetting['type'];

export const BACKGROUND_TYPES: readonly BackgroundType[] = [
  'solid',
  'gradient',
  'mesh',
  'particles',
  'image',
  'video',
];

/** Frames per second of the canvas backgrounds (design §8: "capped at 30 fps"). */
export const BACKGROUND_FPS = 30;

/** A sensible starting value when the user switches to a type (colours from the theme). */
export function defaultBackground(
  type: BackgroundType,
  accent: string,
  bg: string,
): BackgroundSetting {
  switch (type) {
    case 'solid':
      return { type: 'solid' };
    case 'gradient':
      return {
        type: 'gradient',
        stops: [
          { color: bg, position: 0 },
          { color: accent, position: 1 },
        ],
        angle: 135,
        animated: false,
      };
    case 'mesh':
      return { type: 'mesh', colors: [accent, '#3d6b6b', '#5b3f7a'], speed: 0.3 };
    case 'particles':
      return { type: 'particles', density: 0.3, speed: 0.2 };
    case 'image':
      return { type: 'image', path: '', blur: 0, dim: 30, position: 'center', fit: 'cover' };
    case 'video':
      return {
        type: 'video',
        path: '',
        blur: 0,
        dim: 40,
        position: 'center',
        fit: 'cover',
        pauseWhenUnfocused: true,
      };
  }
}

/** `linear-gradient(135deg, #a 0%, #b 100%)`. Values come from the validated setting. */
export function gradientCss(background: Extract<BackgroundSetting, { type: 'gradient' }>): string {
  const stops = [...background.stops]
    .sort((a, b) => a.position - b.position)
    .map((stop) => `${stop.color} ${String(Math.round(stop.position * 100))}%`);
  return `linear-gradient(${String(background.angle)}deg, ${stops.join(', ')})`;
}

/** Whether anything is drawn behind the panels (they then use the glass tokens). */
export function hasBackdrop(background: BackgroundSetting): boolean {
  if (background.type === 'solid') return false;
  if (background.type === 'image' || background.type === 'video') return background.path !== '';
  return true;
}

// ---- Mesh / aurora ---------------------------------------------------------------------------

export interface Blob {
  x: number;
  y: number;
  radius: number;
  color: string;
}

/**
 * Soft blobs that drift on slow Lissajous paths. `t` is seconds, positions are fractions of the
 * viewport. `speed` 0 freezes them.
 */
export function meshBlobs(colors: readonly string[], speed: number, t: number): Blob[] {
  const time = t * (0.02 + speed * 0.1);
  return colors.map((color, index) => {
    const phase = index * 2.399; // golden angle: blobs never line up
    return {
      x: 0.5 + 0.35 * Math.sin(time * (0.7 + index * 0.13) + phase),
      y: 0.5 + 0.3 * Math.cos(time * (0.5 + index * 0.17) + phase * 1.3),
      radius: 0.35 + 0.1 * Math.sin(time * 0.3 + phase),
      color,
    };
  });
}

// ---- Particles -------------------------------------------------------------------------------

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

/** 20 dots at density 0, 220 at density 1 (sparse on purpose). */
export function particleCount(density: number): number {
  return Math.round(20 + Math.max(0, Math.min(1, density)) * 200);
}

/** A small deterministic PRNG (mulberry32), so the starfield is the same on every start. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createParticles(count: number, seed = 42): Particle[] {
  const random = seededRandom(seed);
  return Array.from({ length: count }, () => {
    const angle = random() * Math.PI * 2;
    const velocity = 0.2 + random() * 0.8;
    return {
      x: random(),
      y: random(),
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      size: 0.6 + random() * 1.4,
      phase: random() * Math.PI * 2,
    };
  });
}

/** Moves every particle by `dt` seconds (fractions of the viewport), wrapping at the edges. */
export function stepParticles(particles: Particle[], speed: number, dt: number): void {
  const factor = (0.002 + speed * 0.02) * dt;
  for (const p of particles) {
    p.x = (((p.x + p.vx * factor) % 1) + 1) % 1;
    p.y = (((p.y + p.vy * factor) % 1) + 1) % 1;
  }
}

/** A slow twinkle between 0.25 and 0.85 opacity. */
export function particleAlpha(particle: Particle, t: number): number {
  return 0.55 + 0.3 * Math.sin(t * 0.8 + particle.phase);
}

/** MIME type for a stored background file (for the Blob the renderer creates). */
export function mediaMime(fileName: string): string {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  const types: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    avif: 'image/avif',
    mp4: 'video/mp4',
    webm: 'video/webm',
  };
  return types[ext] ?? 'application/octet-stream';
}

export const BACKGROUND_POSITIONS = ['center', 'top', 'bottom', 'left', 'right'] as const;
