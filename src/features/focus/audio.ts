/**
 * Focus sounds (docs/features/reviews-journal-focus.md "Focus mode"): a soft chime at the end of a
 * session or break, and an ambient loop while focusing. The built-in ambient sounds (rain, café,
 * white noise, forest) are generated with the Web Audio API instead of shipping recordings: no
 * files to bundle, no licences, and they never repeat audibly. The user's own files are played
 * from the bytes stored by the `sound_*` commands.
 *
 * Everything here is a no-op where Web Audio is missing (tests).
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { logger } from '@/services/logger';

export const BUILTIN_AMBIENTS = ['rain', 'cafe', 'white', 'forest'] as const;
export type BuiltinAmbient = (typeof BUILTIN_AMBIENTS)[number];

export interface AmbientHandle {
  setVolume: (volume: number) => void;
  stop: () => void;
}

let shared: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return null;
  shared ??= new window.AudioContext();
  if (shared.state === 'suspended') void shared.resume();
  return shared;
}

/** A soft two-note chime (end of a session or break). */
export function playChime(volume: number): void {
  const ctx = context();
  if (!ctx || volume <= 0) return;
  const start = ctx.currentTime + 0.02;
  [
    [659.25, 0],
    [987.77, 0.18],
  ].forEach(([freq, delay]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq ?? 660;
    const at = start + (delay ?? 0);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.18 * volume, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 1.5);
  });
}

type NoiseColor = 'white' | 'pink' | 'brown';

function noiseBuffer(ctx: AudioContext, color: NoiseColor, seconds = 4): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      if (color === 'white') data[i] = white * 0.5;
      else if (color === 'pink') {
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
      } else {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
    }
  }
  return buffer;
}

function loopNoise(ctx: AudioContext, color: NoiseColor, into: AudioNode): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx, color);
  source.loop = true;
  source.connect(into);
  source.start();
  return source;
}

/** Schedules short random events (drops, birds, cups) until stopped. */
function sprinkle(every: [number, number], fire: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alive = true;
  const next = (): void => {
    if (!alive) return;
    timer = setTimeout(
      () => {
        fire();
        next();
      },
      every[0] + Math.random() * (every[1] - every[0]),
    );
  };
  next();
  return () => {
    alive = false;
    clearTimeout(timer);
  };
}

function blip(
  ctx: AudioContext,
  out: AudioNode,
  options: { from: number; to: number; duration: number; level: number; type?: OscillatorType },
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const pan = ctx.createStereoPanner();
  pan.pan.value = Math.random() * 1.6 - 0.8;
  osc.type = options.type ?? 'sine';
  const at = ctx.currentTime + 0.01;
  osc.frequency.setValueAtTime(options.from, at);
  osc.frequency.exponentialRampToValueAtTime(options.to, at + options.duration);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(options.level, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + options.duration);
  osc.connect(gain).connect(pan).connect(out);
  osc.start(at);
  osc.stop(at + options.duration + 0.05);
}

/** Starts a generated ambient loop. */
export function startBuiltinAmbient(kind: BuiltinAmbient, volume: number): AmbientHandle | null {
  const ctx = context();
  if (!ctx) return null;
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 1.5);
  master.connect(ctx.destination);
  const sources: AudioScheduledSourceNode[] = [];
  const stops: (() => void)[] = [];

  if (kind === 'white') {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 9000;
    filter.connect(master);
    sources.push(loopNoise(ctx, 'white', filter));
  } else if (kind === 'rain') {
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 400;
    const bed = ctx.createGain();
    bed.gain.value = 0.9;
    filter.connect(bed).connect(master);
    sources.push(loopNoise(ctx, 'pink', filter));
    stops.push(
      sprinkle([30, 140], () => {
        blip(ctx, master, {
          from: 2400 + Math.random() * 2600,
          to: 900,
          duration: 0.05,
          level: 0.05,
          type: 'triangle',
        });
      }),
    );
  } else if (kind === 'cafe') {
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 650;
    band.Q.value = 0.7;
    const murmur = ctx.createGain();
    murmur.gain.value = 0.8;
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 0.35;
    depth.gain.value = 0.25;
    lfo.connect(depth).connect(murmur.gain);
    lfo.start();
    sources.push(lfo);
    band.connect(murmur).connect(master);
    sources.push(loopNoise(ctx, 'brown', band));
    stops.push(
      sprinkle([2500, 9000], () => {
        blip(ctx, master, {
          from: 3100 + Math.random() * 900,
          to: 2900,
          duration: 0.6,
          level: 0.025,
        });
      }),
    );
  } else {
    // Forest: wind through leaves (brown noise, slowly breathing filter) and distant birds.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 0.08;
    depth.gain.value = 350;
    lfo.connect(depth).connect(filter.frequency);
    lfo.start();
    sources.push(lfo);
    filter.connect(master);
    sources.push(loopNoise(ctx, 'brown', filter));
    stops.push(
      sprinkle([1800, 7000], () => {
        const base = 2200 + Math.random() * 1800;
        const notes = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < notes; i += 1) {
          setTimeout(() => {
            blip(ctx, master, { from: base * 1.25, to: base, duration: 0.12, level: 0.03 });
          }, i * 140);
        }
      }),
    );
  }

  return {
    setVolume: (next) => {
      master.gain.setTargetAtTime(Math.max(0, Math.min(1, next)), ctx.currentTime, 0.2);
    },
    stop: () => {
      for (const stop of stops) stop();
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      setTimeout(() => {
        for (const source of sources) {
          try {
            source.stop();
          } catch {
            // Already stopped.
          }
        }
        master.disconnect();
      }, 1500);
    },
  };
}

/** Plays one of the user's stored sounds in a loop. */
export async function startCustomAmbient(
  file: string,
  volume: number,
): Promise<AmbientHandle | null> {
  if (!isTauri()) return null;
  try {
    const bytes = await invoke<ArrayBuffer>('sound_read', { name: file });
    const url = URL.createObjectURL(new Blob([bytes]));
    const audio = new Audio(url);
    audio.loop = true;
    audio.volume = Math.max(0, Math.min(1, volume));
    await audio.play();
    return {
      setVolume: (next) => {
        audio.volume = Math.max(0, Math.min(1, next));
      },
      stop: () => {
        audio.pause();
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    logger.warn('custom ambient sound failed', error);
    return null;
  }
}

/** Stores a picked audio file; returns its stored file name. */
export async function importSound(file: File): Promise<string> {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  const bytes = new Uint8Array(await file.arrayBuffer());
  return invoke<string>('sound_save', bytes, { headers: { 'x-sound-ext': ext } });
}

export async function deleteSound(file: string): Promise<void> {
  if (!isTauri()) return;
  await invoke('sound_delete', { name: file });
}
