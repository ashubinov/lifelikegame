import { describe, expect, it } from 'vitest';
import { detectImageType, extensionFor, isAnimatedGif, mimeFor } from './avatar';

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

/** A minimal GIF with `frames` 1×1 frames, a global colour table of 2 entries. */
function gif(frames: number): Uint8Array {
  const out: number[] = [
    0x47,
    0x49,
    0x46,
    0x38,
    0x39,
    0x61, // GIF89a
    1,
    0,
    1,
    0,
    0x80,
    0,
    0, // logical screen, global table flag, 2 colours
    0,
    0,
    0,
    255,
    255,
    255, // colour table
  ];
  for (let i = 0; i < frames; i += 1) {
    out.push(0x21, 0xf9, 4, 0, 0, 0, 0, 0); // graphic control extension
    out.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0); // image descriptor, no local table
    out.push(2, 2, 0x44, 0x01, 0); // LZW data: min code size, one sub-block, terminator
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

describe('detectImageType', () => {
  it('recognises png, jpeg, gif and webp by their magic bytes', () => {
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d))).toBe('image/png');
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(detectImageType(gif(1))).toBe('image/gif');
    expect(detectImageType(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe(
      'image/webp',
    );
  });
  it('rejects anything else, whatever the file is called', () => {
    expect(detectImageType(bytes(0x25, 0x50, 0x44, 0x46))).toBeNull(); // PDF
    expect(detectImageType(bytes())).toBeNull();
    expect(
      detectImageType(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45)),
    ).toBeNull();
  });
});

describe('isAnimatedGif', () => {
  it('is true for a GIF with several frames and false for one frame', () => {
    expect(isAnimatedGif(gif(3))).toBe(true);
    expect(isAnimatedGif(gif(2))).toBe(true);
    expect(isAnimatedGif(gif(1))).toBe(false);
  });
  it('is false for other formats and for damaged data', () => {
    expect(isAnimatedGif(bytes(0x89, 0x50, 0x4e, 0x47))).toBe(false);
    expect(isAnimatedGif(gif(2).slice(0, 12))).toBe(false);
    expect(isAnimatedGif(new Uint8Array([...gif(1).slice(0, 19), 0x99, 0x99]))).toBe(false);
  });
});

describe('extensions', () => {
  it('maps mime types to stored extensions and back', () => {
    expect(extensionFor('image/png')).toBe('png');
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('image/gif')).toBe('gif');
    expect(extensionFor('image/webp')).toBe('webp');
    expect(extensionFor('image/avif')).toBe('webp');
    expect(mimeFor('avatar-1.png')).toBe('image/png');
    expect(mimeFor('avatar-1.JPG')).toBe('image/jpeg');
    expect(mimeFor('avatar-1.gif')).toBe('image/gif');
    expect(mimeFor('avatar-1.webp')).toBe('image/webp');
  });
});
