import { useEffect } from 'react';
import { useSetting } from '@/features/settings/hooks';
import { bus } from '@/services/bus';
import { playUiSound } from '@/services/uiSounds';

/**
 * Plays the interface sounds when `appearance.sounds` is on (docs/03-design-system.md §7). Listens
 * to the bus like the other effect layers; nothing else knows about sounds.
 */
export function SoundEffects(): null {
  const enabled = useSetting('appearance.sounds');
  const volume = useSetting('appearance.sound_volume');

  useEffect(() => {
    if (!enabled) return undefined;
    const offs = [
      bus.on('task.completed', () => {
        playUiSound('check', volume);
      }),
      bus.on('habit.logged', () => {
        playUiSound('check', volume);
      }),
      bus.on('level.up', () => {
        playUiSound('level_up', volume);
      }),
      bus.on('achievement.unlocked', () => {
        playUiSound('achievement', volume);
      }),
      bus.on('goal.completed', () => {
        playUiSound('complete_goal', volume);
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [enabled, volume]);

  return null;
}
