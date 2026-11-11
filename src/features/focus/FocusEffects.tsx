import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { breakEndMs } from '@/domain/focus/cycle';
import { plannedEndMs } from '@/domain/focus/rules';
import { bus } from '@/services/bus';
import { systemClock } from '@/services/clock';
import { toast } from '@/ui/toast/toastStore';
import { useSetting } from '../settings/hooks';
import { focusActions } from './actions';
import {
  BUILTIN_AMBIENTS,
  playChime,
  startBuiltinAmbient,
  startCustomAmbient,
  type AmbientHandle,
  type BuiltinAmbient,
} from './audio';
import { useActiveFocus } from './hooks';
import { useFocusMode } from './modeStore';

/** setTimeout cannot wait longer than this (~24.8 days); sessions are hours at most. */
const MAX_TIMEOUT_MS = 2_147_483_647;

function wait(untilMs: number): number {
  return Math.min(Math.max(untilMs - systemClock.now().getTime(), 0), MAX_TIMEOUT_MS);
}

/**
 * Keeps focus mode honest while the dashboard is not on screen (docs/features/reviews-journal-
 * focus.md): finishes a session whose time ran out while the app was closed, fires the end of the
 * running one, announces it (toast + optional chime), runs the break cycle, plays the ambient
 * sound while focusing. Renders nothing; mount once in the shell.
 */
export function FocusEffects(): null {
  const { t } = useTranslation('focus');
  const active = useActiveFocus();
  const pause = useSetting('focus.break');
  const soundAtEnd = useSetting('focus.sound_at_end');
  const volume = useSetting('appearance.sound_volume');
  const ambient = useSetting('focus.ambient_sound');
  const ambientVolume = useSetting('focus.ambient_volume');
  const customSounds = useSetting('focus.custom_sounds');

  // A session left over from the last run, or one that is due right now.
  useEffect(() => {
    void focusActions.finishIfDue();
  }, []);

  // The timer: wake up at the planned end. After a sleep the timeout fires late, which is fine —
  // the minutes come from the timestamps, not from the wait.
  const startedAt = active?.startedAt;
  const planned = active?.plannedMinutes;
  useEffect(() => {
    if (startedAt === undefined || planned === undefined) return undefined;
    const timer = setTimeout(
      () => {
        void focusActions.finishIfDue();
      },
      wait(plannedEndMs(Date.parse(startedAt), planned)),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [startedAt, planned]);

  // The end of a session: toast, chime, then the break of the cycle.
  useEffect(
    () =>
      bus.on('focus.session_ended', (event) => {
        if (event.minutes <= 0 && !event.abandoned) return;
        useFocusMode.getState().setOverlay(false);
        if (event.abandoned) {
          toast.show({ title: t('abandoned_title'), description: t('abandoned_detail') });
          return;
        }
        toast.success(
          t(event.completed ? 'done_title' : 'stopped_title'),
          event.xp > 0
            ? t('done_detail', { minutes: event.minutes, xp: event.xp })
            : t('done_detail_no_xp', { minutes: event.minutes }),
        );
        if (!event.completed) return;
        if (soundAtEnd) playChime(volume);
        void focusActions.afterSession().then((next) => {
          if (next.started) return;
          toast.show({
            title: t(next.kind === 'long' ? 'break.offer_long' : 'break.offer_short', {
              minutes: next.minutes,
            }),
            duration: 15_000,
            action: {
              label: t('break.start'),
              onClick: () => {
                void focusActions.startBreak(next.kind, next.minutes);
              },
            },
          });
        });
      }),
    [t, soundAtEnd, volume],
  );

  // The end of a break.
  const breakStart = pause?.startedAt;
  const breakMinutes = pause?.minutes;
  useEffect(() => {
    if (breakStart === undefined || breakMinutes === undefined) return undefined;
    const timer = setTimeout(
      () => {
        void focusActions.endBreak();
        if (soundAtEnd) playChime(volume);
        toast.show({
          title: t('break.over'),
          duration: 15_000,
          action: {
            label: t('break.again'),
            onClick: () => {
              void focusActions.start(useFocusMode.getState().lastTaskId);
            },
          },
        });
      },
      wait(breakEndMs({ startedAt: breakStart, minutes: breakMinutes })),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [breakStart, breakMinutes, soundAtEnd, volume, t]);

  // The ambient sound plays while a session runs.
  const handle = useRef<AmbientHandle | null>(null);
  const ambientVolumeRef = useRef(ambientVolume);
  useEffect(() => {
    ambientVolumeRef.current = ambientVolume;
    handle.current?.setVolume(ambientVolume);
  }, [ambientVolume]);

  const running = Boolean(active);
  useEffect(() => {
    if (!running || ambient === 'off') return undefined;
    let cancelled = false;
    const custom = customSounds.find((sound) => sound.id === ambient);
    const begin = async (): Promise<void> => {
      const started = (BUILTIN_AMBIENTS as readonly string[]).includes(ambient)
        ? startBuiltinAmbient(ambient as BuiltinAmbient, ambientVolumeRef.current)
        : custom
          ? await startCustomAmbient(custom.file, ambientVolumeRef.current)
          : null;
      if (cancelled) started?.stop();
      else handle.current = started;
    };
    void begin();
    return () => {
      cancelled = true;
      handle.current?.stop();
      handle.current = null;
    };
  }, [running, ambient, customSounds]);

  return null;
}
