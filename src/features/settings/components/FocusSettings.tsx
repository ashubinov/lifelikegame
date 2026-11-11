import { Trash2, Upload } from 'lucide-react';
import { useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { newId } from '@/lib/id';
import { systemClock } from '@/services/clock';
import { logger } from '@/services/logger';
import { systemService } from '@/services/system';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { toast } from '@/ui/toast/toastStore';
import { deleteSound, importSound } from '../../focus/audio';
import { AmbientPicker } from '../../focus/components/AmbientPicker';
import { setSettings } from '../actions';
import { useSetting } from '../hooks';
import { NumberSetting, SwitchSetting } from './controls';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

const MAX_SOUNDS = 20;

/** Settings → Фокус (docs/features/reviews-journal-focus.md "Focus mode"). */
export function FocusSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const custom = useSetting('focus.custom_sounds');
  const current = useSetting('focus.ambient_sound');
  const fileInput = useRef<HTMLInputElement>(null);
  const p = 'focus';

  const onFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const stored = await importSound(file);
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || stored;
      const id = `custom:${newId(systemClock.now())}`;
      await setSettings({
        'focus.custom_sounds': [...custom, { id, name, file: stored }].slice(0, MAX_SOUNDS),
        'focus.ambient_sound': id,
      });
      toast.success(t(`${p}.sounds.added`, { name }));
    } catch (error) {
      logger.warn('sound import failed', error);
      toast.error(t(`${p}.sounds.failed`));
    }
  };

  const remove = async (id: string, file: string): Promise<void> => {
    try {
      await deleteSound(file);
    } catch (error) {
      logger.warn('sound delete failed', error);
    }
    await setSettings({
      'focus.custom_sounds': custom.filter((sound) => sound.id !== id),
      ...(current === id ? { 'focus.ambient_sound': 'off' } : {}),
    });
  };

  return (
    <Section title={t('sections.focus')}>
      <NumberSetting
        setting="focus.length_minutes"
        label={t(`${p}.length`)}
        min={1}
        max={180}
        suffix={t(`${p}.min`)}
      />
      <NumberSetting
        setting="focus.short_break_minutes"
        label={t(`${p}.short_break`)}
        min={1}
        max={60}
        suffix={t(`${p}.min`)}
      />
      <NumberSetting
        setting="focus.long_break_minutes"
        label={t(`${p}.long_break`)}
        min={1}
        max={120}
        suffix={t(`${p}.min`)}
      />
      <NumberSetting
        setting="focus.long_break_every"
        label={t(`${p}.long_every.label`)}
        description={t(`${p}.long_every.description`)}
        min={2}
        max={12}
      />
      <SwitchSetting
        setting="focus.auto_start_breaks"
        label={t(`${p}.auto_breaks.label`)}
        description={t(`${p}.auto_breaks.description`)}
      />
      <SwitchSetting
        setting="focus.sound_at_end"
        label={t(`${p}.sound_at_end.label`)}
        description={t(`${p}.sound_at_end.description`)}
      />
      <SwitchSetting
        setting="focus.strict"
        label={t(`${p}.strict.label`)}
        description={t(`${p}.strict.description`)}
      />
      <SwitchSetting
        setting="focus.overlay_on_start"
        label={t(`${p}.overlay.label`)}
        description={t(`${p}.overlay.description`)}
      />
      <SettingRow
        label={t(`${p}.ambient.label`)}
        description={t(`${p}.ambient.description`)}
        stacked
      >
        {() => <AmbientPicker />}
      </SettingRow>
      <SettingRow label={t(`${p}.sounds.label`)} description={t(`${p}.sounds.description`)} stacked>
        {() => (
          <div className="space-y-2">
            {custom.length > 0 ? (
              <ul className="divide-y divide-border rounded-md border border-border">
                {custom.map((sound) => (
                  <li
                    key={sound.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-[13px]"
                  >
                    <span className="truncate text-text">{sound.name}</span>
                    <IconButton
                      size="sm"
                      label={t(`${p}.sounds.remove`, { name: sound.name })}
                      onClick={() => void remove(sound.id, sound.file)}
                      icon={<Trash2 size={13} strokeWidth={1.75} />}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            <input
              ref={fileInput}
              type="file"
              accept="audio/*,.mp3,.ogg,.wav,.m4a,.flac,.opus"
              className="hidden"
              onChange={(event) => {
                void onFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button
              size="sm"
              disabled={!systemService.isAvailable() || custom.length >= MAX_SOUNDS}
              onClick={() => fileInput.current?.click()}
            >
              <Upload size={13} strokeWidth={1.75} aria-hidden="true" />
              {t(`${p}.sounds.add`)}
            </Button>
          </div>
        )}
      </SettingRow>
    </Section>
  );
}
