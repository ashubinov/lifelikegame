/**
 * Draws `appearance.background` behind the app shell (docs/03-design-system.md §8) and marks the
 * root with `data-backdrop` so the panels switch to the glass tokens (see `index.css`).
 *
 * Canvas backgrounds run at most at 30 fps, stop while the window is hidden, and draw one still
 * frame when motion is reduced or off. Media files come from `<appData>/assets/backgrounds/`
 * through the `background_read` command.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  BACKGROUND_FPS,
  createParticles,
  gradientCss,
  hasBackdrop,
  meshBlobs,
  mediaMime,
  particleAlpha,
  particleCount,
  stepParticles,
  type BackgroundSetting,
} from '@/domain/theme/background';
import { useSetting } from '@/features/settings/hooks';
import { backgroundFiles } from '@/services/backgroundFiles';
import { logger } from '@/services/logger';

type Animated = 'full' | 'still';

function useAnimated(): Animated {
  const [motion, setMotion] = useState(() => document.documentElement.dataset.motion ?? 'full');
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setMotion(document.documentElement.dataset.motion ?? 'full');
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion'],
    });
    return () => {
      observer.disconnect();
    };
  }, []);
  return motion === 'full' ? 'full' : 'still';
}

/** Runs `draw(seconds, dtSeconds)` at most 30 times a second while the page is visible. */
function useFrameLoop(draw: (t: number, dt: number) => void, animated: Animated): void {
  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
  });
  useEffect(() => {
    if (animated === 'still') {
      // One still frame, redrawn when the window size changes.
      const still = (): void => {
        drawRef.current(12, 0);
      };
      still();
      window.addEventListener('resize', still);
      return () => {
        window.removeEventListener('resize', still);
      };
    }
    let frame = 0;
    let last = 0;
    const start = performance.now();
    const interval = 1000 / BACKGROUND_FPS;
    const tick = (now: number): void => {
      frame = requestAnimationFrame(tick);
      if (document.hidden || now - last < interval) return;
      const dt = last === 0 ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      drawRef.current((now - start) / 1000, dt);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [animated]);
}

/** Keeps the canvas at half the window resolution (the effects are soft; it halves the fill cost). */
function fitCanvas(node: HTMLCanvasElement): void {
  const scale = Math.min(1, window.devicePixelRatio || 1) * 0.5;
  const width = Math.max(1, Math.round(window.innerWidth * scale));
  const height = Math.max(1, Math.round(window.innerHeight * scale));
  if (node.width !== width) node.width = width;
  if (node.height !== height) node.height = height;
}

function MeshCanvas({
  background,
}: {
  background: Extract<BackgroundSetting, { type: 'mesh' }>;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const animated = useAnimated();
  useFrameLoop((t) => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    fitCanvas(node);
    const { width, height } = node;
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    for (const blob of meshBlobs(background.colors, background.speed, t)) {
      const radius = blob.radius * Math.max(width, height);
      const gradient = ctx.createRadialGradient(
        blob.x * width,
        blob.y * height,
        0,
        blob.x * width,
        blob.y * height,
        radius,
      );
      gradient.addColorStop(0, `${blob.color}59`);
      gradient.addColorStop(1, `${blob.color}00`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.globalCompositeOperation = 'source-over';
  }, animated);
  return (
    <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 h-full w-full blur-2xl" />
  );
}

function ParticlesCanvas({
  background,
}: {
  background: Extract<BackgroundSetting, { type: 'particles' }>;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const animated = useAnimated();
  const particles = useRef(createParticles(particleCount(background.density)));
  useEffect(() => {
    particles.current = createParticles(particleCount(background.density));
  }, [background.density]);
  useFrameLoop((t, dt) => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    fitCanvas(node);
    const { width, height } = node;
    stepParticles(particles.current, background.speed, dt);
    ctx.clearRect(0, 0, width, height);
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
    ctx.fillStyle = color || '#ffffff';
    for (const p of particles.current) {
      ctx.globalAlpha = particleAlpha(p, t) * 0.6;
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, p.size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, animated);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 h-full w-full" />;
}

/** Reads a stored background file into an object URL (revoked on change / unmount). */
function useMediaUrl(path: string): string | null {
  const [url, setUrl] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path || !backgroundFiles.available()) return undefined;
    let cancelled = false;
    let created: string | null = null;
    backgroundFiles
      .read(path)
      .then((bytes) => {
        if (cancelled) return;
        created = URL.createObjectURL(new Blob([bytes], { type: mediaMime(path) }));
        setUrl({ path, url: created });
      })
      .catch((error: unknown) => {
        logger.error('reading the background file failed', error);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [path]);
  return url?.path === path ? url.url : null;
}

const POSITIONS: Record<string, string> = {
  center: 'center',
  top: 'center top',
  bottom: 'center bottom',
  left: 'left center',
  right: 'right center',
};

function MediaLayer({
  background,
}: {
  background: Extract<BackgroundSetting, { type: 'image' | 'video' }>;
}): ReactElement | null {
  const url = useMediaUrl(background.path);
  const video = useRef<HTMLVideoElement>(null);
  const animated = useAnimated();
  const pauseWhenUnfocused = background.type === 'video' && background.pauseWhenUnfocused;

  useEffect(() => {
    const node = video.current;
    if (!node) return undefined;
    const sync = (): void => {
      const shouldPlay =
        animated === 'full' && !document.hidden && (!pauseWhenUnfocused || document.hasFocus());
      if (shouldPlay) void node.play().catch(() => undefined);
      else node.pause();
    };
    sync();
    window.addEventListener('focus', sync);
    window.addEventListener('blur', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [url, animated, pauseWhenUnfocused]);

  if (!url) return null;
  const style = {
    objectFit: background.fit,
    objectPosition: POSITIONS[background.position] ?? 'center',
    filter: background.blur > 0 ? `blur(${String(background.blur)}px)` : undefined,
    // Blur bleeds transparent edges: scale slightly so they stay off-screen.
    transform: background.blur > 0 ? 'scale(1.06)' : undefined,
  } as const;
  return (
    <>
      {background.type === 'video' ? (
        <video
          ref={video}
          src={url}
          muted
          loop
          playsInline
          aria-hidden="true"
          className="absolute inset-0 h-full w-full"
          style={style}
        />
      ) : (
        <img src={url} alt="" className="absolute inset-0 h-full w-full" style={style} />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black"
        style={{ opacity: background.dim / 100 }}
      />
    </>
  );
}

function Layer({ background }: { background: BackgroundSetting }): ReactElement | null {
  switch (background.type) {
    case 'solid':
      return null;
    case 'gradient':
      return (
        <div
          aria-hidden="true"
          className={background.animated ? 'bg-drift absolute inset-0' : 'absolute inset-0'}
          style={{ backgroundImage: gradientCss(background) }}
        />
      );
    case 'mesh':
      return <MeshCanvas background={background} />;
    case 'particles':
      return <ParticlesCanvas background={background} />;
    case 'image':
    case 'video':
      return <MediaLayer background={background} />;
  }
}

export function AppBackground(): ReactElement | null {
  const background = useSetting('appearance.background');
  const active = hasBackdrop(background);

  useEffect(() => {
    const root = document.documentElement;
    if (active) root.dataset.backdrop = 'on';
    else delete root.dataset.backdrop;
    return () => {
      delete root.dataset.backdrop;
    };
  }, [active]);

  if (!active) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-bg"
      data-testid="app-background"
    >
      <Layer background={background} />
    </div>
  );
}
