import { AlertTriangle, Pencil, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HOTKEY_ACTIONS,
  HOTKEY_GROUPS,
  hotkeyLabelKey,
  chordFromEvent,
  conflictingIds,
  effectiveBindings,
  hotkeyAction,
  toAccelerator,
} from '@/domain/hotkeyCatalog';
import { useGlobalShortcutStatus } from '@/services/system';
import { Button } from '@/ui/Button';
import { HotkeyKeys } from '@/ui/HotkeyKeys';
import { IconButton } from '@/ui/IconButton';
import { toast } from '@/ui/toast/toastStore';
import { useSettingBinding } from '../hooks';
import { reportFailure } from './reportFailure';
import { Section } from './Section';

/** A bare key may start a sequence: wait this long for the next one. */
const SEQUENCE_WAIT_MS = 900;

function omit(record: Readonly<Record<string, string>>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}

/** Records a shortcut: chords until a pause, Enter or a modifier combo; Esc cancels, Backspace clears. */
function Recorder({
  global,
  onDone,
  onCancel,
}: {
  global: boolean;
  onDone: (combo: string) => void;
  onCancel: () => void;
}): ReactElement {
  const { t } = useTranslation('settings');
  const [chords, setChords] = useState<string[]>([]);
  const chordsRef = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const finish = (list: string[]): void => {
      clearTimeout(timer.current);
      if (list.length > 0) onDone(list.join(' '));
    };
    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape' && chordsRef.current.length === 0) {
        onCancel();
        return;
      }
      if (event.key === 'Backspace' && chordsRef.current.length === 0) {
        onDone('');
        return;
      }
      if (event.key === 'Enter' && chordsRef.current.length > 0) {
        finish(chordsRef.current);
        return;
      }
      const chord = chordFromEvent(event);
      if (!chord) return;
      const next = [...chordsRef.current, chord];
      chordsRef.current = next;
      setChords(next);
      const modified = event.ctrlKey || event.altKey || event.metaKey;
      clearTimeout(timer.current);
      if (global || modified || next.length >= 3) finish(next);
      else
        timer.current = setTimeout(() => {
          finish(chordsRef.current);
        }, SEQUENCE_WAIT_MS);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      clearTimeout(timer.current);
    };
  }, [global, onDone, onCancel]);

  return (
    <span
      className="flex items-center gap-2 rounded-md border border-accent px-2 py-1 text-[12px] text-accent"
      role="status"
    >
      {chords.length > 0 ? (
        <HotkeyKeys combo={chords.join(' ')} thenLabel={t('hotkeys.then')} />
      ) : (
        t('hotkeys.recording')
      )}
      <IconButton
        size="sm"
        label={t('hotkeys.cancel')}
        onClick={onCancel}
        icon={<X size={12} strokeWidth={1.75} />}
      />
    </span>
  );
}

/** Settings → Горячие клавиши: every action, its key, rebind / reset, conflicts, global status. */
export function HotkeysSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const binding = useSettingBinding('hotkeys.bindings');
  const overrides = binding.value;
  const bindings = useMemo(() => effectiveBindings(overrides), [overrides]);
  const conflicts = useMemo(() => conflictingIds(bindings), [bindings]);
  const globalStatus = useGlobalShortcutStatus((state) => state.results);
  const [recording, setRecording] = useState<string | null>(null);
  const translate = t as unknown as (key: string, options?: Record<string, unknown>) => string;

  const save = (id: string, combo: string): void => {
    setRecording(null);
    const action = hotkeyAction(id);
    if (!action) return;
    if (action.scope === 'global' && combo !== '' && toAccelerator(combo) === null) {
      toast.error(t('hotkeys.global_needs_modifier'));
      return;
    }
    const next =
      combo === action.defaultCombo ? omit(overrides, id) : { ...overrides, [id]: combo };
    binding.set(next).catch(reportFailure('hotkeys.bindings'));
  };

  return (
    <Section title={t('sections.hotkeys')}>
      <p className="mb-2 text-[13px] text-text-muted">{t('hotkeys.description')}</p>
      {HOTKEY_GROUPS.map((group) => (
        <div key={group} className="mb-4">
          <h3 className="mb-1 text-[12px] tracking-wide text-text-faint uppercase">
            {translate(`hotkeys.groups.${group}`)}
          </h3>
          <ul className="divide-y divide-border">
            {HOTKEY_ACTIONS.filter((action) => action.group === group).map((action) => {
              const combo = bindings.get(action.id) ?? '';
              const changed = Object.hasOwn(overrides, action.id);
              const failed = globalStatus.find((r) => r.id === action.id && !r.ok);
              return (
                <li key={action.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 text-[13px] text-text">
                    {translate(`hotkeys.actions.${hotkeyLabelKey(action.id)}`)}
                    {conflicts.has(action.id) ? (
                      <span className="ml-2 inline-flex items-center gap-1 text-[12px] text-warning">
                        <AlertTriangle size={12} strokeWidth={1.75} aria-hidden="true" />
                        {t('hotkeys.conflict')}
                      </span>
                    ) : null}
                    {failed ? (
                      <span className="mt-0.5 block text-[12px] text-danger">
                        {t('hotkeys.global_failed', { error: failed.error ?? '' })}
                      </span>
                    ) : null}
                  </span>
                  {recording === action.id ? (
                    <Recorder
                      global={action.scope === 'global'}
                      onDone={(next) => {
                        save(action.id, next);
                      }}
                      onCancel={() => {
                        setRecording(null);
                      }}
                    />
                  ) : combo ? (
                    <HotkeyKeys combo={combo} thenLabel={t('hotkeys.then')} />
                  ) : (
                    <span className="text-[12px] text-text-faint">{t('hotkeys.none')}</span>
                  )}
                  <IconButton
                    size="sm"
                    label={t('hotkeys.change')}
                    onClick={() => {
                      setRecording(action.id);
                    }}
                    icon={<Pencil size={12} strokeWidth={1.75} />}
                  />
                  <IconButton
                    size="sm"
                    label={t('hotkeys.reset')}
                    disabled={!changed}
                    onClick={() => {
                      binding
                        .set(omit(overrides, action.id))
                        .catch(reportFailure('hotkeys.bindings'));
                    }}
                    icon={<RotateCcw size={12} strokeWidth={1.75} />}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <Button
        size="sm"
        disabled={binding.isDefault}
        onClick={() => {
          binding.reset().catch(reportFailure('hotkeys.bindings'));
        }}
      >
        {t('hotkeys.reset_all')}
      </Button>
    </Section>
  );
}
