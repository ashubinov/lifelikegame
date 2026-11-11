import { describe, expect, it } from 'vitest';
import { backgroundSchema } from '../settings/schema';
import {
  BACKGROUND_TYPES,
  createParticles,
  defaultBackground,
  gradientCss,
  hasBackdrop,
  meshBlobs,
  mediaMime,
  particleAlpha,
  particleCount,
  stepParticles,
} from './background';

describe('backgrounds', () => {
  it('every default is a valid setting', () => {
    for (const type of BACKGROUND_TYPES) {
      expect(
        backgroundSchema.safeParse(defaultBackground(type, '#7C8CFF', '#0E0F11')).success,
      ).toBe(true);
    }
  });

  it('builds a sorted CSS gradient', () => {
    expect(
      gradientCss({
        type: 'gradient',
        stops: [
          { color: '#FFFFFF', position: 1 },
          { color: '#000000', position: 0 },
        ],
        angle: 90,
        animated: false,
      }),
    ).toBe('linear-gradient(90deg, #000000 0%, #FFFFFF 100%)');
  });

  it('draws nothing for solid or a media type without a file', () => {
    expect(hasBackdrop({ type: 'solid' })).toBe(false);
    expect(hasBackdrop(defaultBackground('image', '#000000', '#000000'))).toBe(false);
    expect(hasBackdrop(defaultBackground('mesh', '#000000', '#000000'))).toBe(true);
  });

  it('mesh blobs stay in view and freeze with speed 0', () => {
    for (let t = 0; t < 600; t += 37) {
      for (const blob of meshBlobs(['#111111', '#222222', '#333333'], 1, t)) {
        expect(blob.x).toBeGreaterThanOrEqual(0.1);
        expect(blob.x).toBeLessThanOrEqual(0.9);
        expect(blob.y).toBeGreaterThanOrEqual(0.15);
        expect(blob.y).toBeLessThanOrEqual(0.85);
      }
    }
    const a = meshBlobs(['#111111'], 0, 10);
    const b = meshBlobs(['#111111'], 0, 10);
    expect(a).toEqual(b);
  });

  it('particles are deterministic, sparse, wrap around and twinkle softly', () => {
    expect(particleCount(0)).toBe(20);
    expect(particleCount(1)).toBe(220);
    const a = createParticles(10);
    expect(createParticles(10)).toEqual(a);
    for (let i = 0; i < 1000; i += 1) stepParticles(a, 1, 1 / 30);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(1);
      const alpha = particleAlpha(p, 3);
      expect(alpha).toBeGreaterThanOrEqual(0.25);
      expect(alpha).toBeLessThanOrEqual(0.85);
    }
  });

  it('knows the media types the Rust side accepts', () => {
    expect(mediaMime('background-1.webm')).toBe('video/webm');
    expect(mediaMime('background-1.JPG')).toBe('image/jpeg');
  });
});
