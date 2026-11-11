/**
 * Interface sounds (docs/03-design-system.md §7 "Sounds"): off by default; when on, a soft click on
 * a check, a gentle chime on a level-up and a two-note bell on an achievement. They are synthesised
 * with Web Audio like the focus sounds (no files to bundle, no licences), short and quiet.
 * Everything is a no-op where Web Audio is missing (tests).
 */
export const UI_SOUNDS = ['check', 'level_up', 'achievement', 'complete_goal'] as const;
export type UiSound = (typeof UI_SOUNDS)[number];

let shared: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return null;
  shared ??= new window.AudioContext();
  if (shared.state === 'suspended') void shared.resume();
  return shared;
}

interface Note {
  freq: number;
  at: number;
  length: number;
  gain: number;
  type?: OscillatorType;
}

/** The notes of each sound (seconds, relative gain). Kept soft: sine / triangle only. */
export const SOUND_NOTES: Record<UiSound, readonly Note[]> = {
  check: [
    { freq: 1318.5, at: 0, length: 0.07, gain: 0.5, type: 'triangle' },
    { freq: 1760, at: 0.035, length: 0.09, gain: 0.35, type: 'sine' },
  ],
  level_up: [
    { freq: 523.25, at: 0, length: 0.9, gain: 0.5 },
    { freq: 659.25, at: 0.12, length: 0.9, gain: 0.45 },
    { freq: 783.99, at: 0.24, length: 1.1, gain: 0.4 },
    { freq: 1046.5, at: 0.36, length: 1.4, gain: 0.3 },
  ],
  achievement: [
    { freq: 880, at: 0, length: 1.0, gain: 0.45 },
    { freq: 1318.5, at: 0.16, length: 1.3, gain: 0.35 },
  ],
  complete_goal: [
    { freq: 587.33, at: 0, length: 0.8, gain: 0.45 },
    { freq: 880, at: 0.14, length: 1.2, gain: 0.4 },
  ],
};

/** Peak loudness at volume 1 (the master is deliberately quiet). */
const MASTER = 0.16;

export function playUiSound(sound: UiSound, volume: number): void {
  const ctx = context();
  if (!ctx || volume <= 0) return;
  const start = ctx.currentTime + 0.01;
  for (const note of SOUND_NOTES[sound]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = note.type ?? 'sine';
    osc.frequency.value = note.freq;
    const at = start + note.at;
    const peak = Math.max(0.0002, MASTER * note.gain * Math.min(1, volume));
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + note.length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + note.length + 0.05);
  }
}
