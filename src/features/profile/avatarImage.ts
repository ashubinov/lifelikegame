/**
 * Browser-side half of the avatar pipeline: decode, crop to a 512×512 square and re-encode as
 * webp, lowering the quality until the file fits the 200 KB budget. Animated GIFs that the user
 * wants to keep animated are stored untouched (docs/features/profile-and-onboarding.md).
 */
import {
  AVATAR_SIZE,
  MAX_AVATAR_BYTES,
  MAX_SOURCE_BYTES,
  QUALITY_STEPS,
  detectImageType,
  extensionFor,
  isAnimatedGif,
} from '@/domain/avatar';

export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EncodedAvatar {
  bytes: Uint8Array;
  extension: 'webp' | 'png' | 'jpg' | 'gif';
}

export type AvatarSourceError = 'too_large' | 'unsupported';

export class AvatarSourceProblem extends Error {
  constructor(readonly code: AvatarSourceError) {
    super(code);
    this.name = 'AvatarSourceProblem';
  }
}

export interface LoadedSource {
  bytes: Uint8Array;
  mime: string;
  animated: boolean;
  /** An object URL for the cropper; revoke it with `URL.revokeObjectURL`. */
  url: string;
}

/** Reads a picked file and checks its real type. */
export async function loadAvatarSource(file: File): Promise<LoadedSource> {
  if (file.size > MAX_SOURCE_BYTES) throw new AvatarSourceProblem('too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectImageType(bytes);
  if (!mime) throw new AvatarSourceProblem('unsupported');
  return {
    bytes,
    mime,
    animated: isAnimatedGif(bytes),
    url: URL.createObjectURL(new Blob([bytes], { type: mime })),
  };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}

/** Crops `source` to the square `area` and encodes it within the size budget. */
export async function cropToAvatar(source: LoadedSource, area: CropArea): Promise<EncodedAvatar> {
  const bitmap = await createImageBitmap(
    new Blob([source.bytes as BlobPart], { type: source.mime }),
  );
  try {
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw new AvatarSourceProblem('unsupported');
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      bitmap,
      area.x,
      area.y,
      area.width,
      area.height,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );

    let best: Blob | null = null;
    for (const quality of QUALITY_STEPS) {
      const blob = await toBlob(canvas, 'image/webp', quality);
      if (!blob) break;
      best = blob;
      // A browser that cannot encode webp silently returns a png: keep whatever came back.
      if (blob.size <= MAX_AVATAR_BYTES || blob.type !== 'image/webp') break;
    }
    best ??= await toBlob(canvas, 'image/png', 1);
    if (!best) throw new AvatarSourceProblem('unsupported');
    return {
      bytes: new Uint8Array(await best.arrayBuffer()),
      extension: extensionFor(best.type),
    };
  } finally {
    bitmap.close();
  }
}

/** The untouched animated GIF, for users who turned `profile.animated_avatar` on. */
export function keepAnimatedGif(source: LoadedSource): EncodedAvatar {
  return { bytes: source.bytes, extension: 'gif' };
}
