/**
 * Pure helpers of the avatar pipeline (docs/features/profile-and-onboarding.md "Avatar"):
 * recognising what the user picked and the size budget of the stored picture.
 */

export const AVATAR_SIZE = 512;
/** A cropped, re-encoded avatar must not exceed this (animated GIFs are exempt). */
export const MAX_AVATAR_BYTES = 200 * 1024;
/** Source files above this are refused before decoding. */
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const AVATAR_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type AvatarMime = (typeof AVATAR_MIME_TYPES)[number];

/** The image type by its magic bytes (the file name and the reported MIME type can lie). */
export function detectImageType(bytes: Uint8Array): AvatarMime | null {
  const at = (i: number): number => bytes[i] ?? -1;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png';
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (
    at(0) === 0x47 && // G
    at(1) === 0x49 && // I
    at(2) === 0x46 && // F
    at(3) === 0x38 // 8
  ) {
    return 'image/gif';
  }
  if (
    at(0) === 0x52 && // R
    at(1) === 0x49 && // I
    at(2) === 0x46 && // F
    at(3) === 0x46 && // F
    at(8) === 0x57 && // W
    at(9) === 0x45 && // E
    at(10) === 0x42 && // B
    at(11) === 0x50 //   P
  ) {
    return 'image/webp';
  }
  return null;
}

/** A GIF with more than one frame: counts image descriptors (`0x2C`) while walking the blocks. */
export function isAnimatedGif(bytes: Uint8Array): boolean {
  if (detectImageType(bytes) !== 'image/gif' || bytes.length < 13) return false;
  const flags = bytes[10] ?? 0;
  let pos = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0);
  let frames = 0;

  const skipSubBlocks = (): void => {
    while (pos < bytes.length) {
      const size = bytes[pos] ?? 0;
      pos += 1;
      if (size === 0) return;
      pos += size;
    }
  };

  while (pos < bytes.length) {
    const block = bytes[pos];
    pos += 1;
    if (block === 0x3b) break; // trailer
    if (block === 0x21) {
      pos += 1; // extension label
      skipSubBlocks();
    } else if (block === 0x2c) {
      frames += 1;
      if (frames > 1) return true;
      const local = bytes[pos + 8] ?? 0;
      pos += 9;
      if (local & 0x80) pos += 3 * 2 ** ((local & 0x07) + 1);
      pos += 1; // LZW minimum code size
      skipSubBlocks();
    } else {
      break; // damaged file
    }
  }
  return false;
}

/** File extension stored for an encoded avatar. */
export function extensionFor(mime: string): 'webp' | 'png' | 'jpg' | 'gif' {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/gif':
      return 'gif';
    default:
      return 'webp';
  }
}

export function mimeFor(fileName: string): AvatarMime {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  return 'image/webp';
}

/** Encoder qualities to try, best first, until the picture fits `MAX_AVATAR_BYTES`. */
export const QUALITY_STEPS: readonly number[] = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];
