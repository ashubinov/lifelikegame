import { Volume2 } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { NativeSelect } from '@/ui/Input';
import { setSetting } from '../../settings/actions';
import { reportFailure } from '../../settings/components/reportFailure';
import { useSetting } from '../../settings/hooks';
import { BUILTIN_AMBIENTS } from '../audio';

/** The ambient sound of focus mode and its volume (off by default). */
export function AmbientPicker({ compact = false }: { compact?: boolean }): ReactElement {
  const { t } = useTranslation('focus');
  const sound = useSetting('focus.ambient_sound');
  const volume = useSetting('focus.ambient_volume');
  const custom = useSetting('focus.custom_sounds');
  return (
    <div className={compact ? 'flex items-center gap-2' : 'flex flex-wrap items-center gap-3'}>
      <NativeSelect
        aria-label={t('ambient.label')}
        value={sound}
        onChange={(event) => {
          setSetting('focus.ambient_sound', event.target.value).catch(reportFailure('ambient'));
        }}
      >
        <option value="off">{t('ambient.off')}</option>
        {BUILTIN_AMBIENTS.map((id) => (
          <option key={id} value={id}>
            {t(`ambient.${id}`)}
          </option>
        ))}
        {custom.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </NativeSelect>
      <label className="flex items-center gap-1.5 text-text-muted">
        <Volume2 size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="sr-only">{t('ambient.volume')}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          disabled={sound === 'off'}
          aria-label={t('ambient.volume')}
          onChange={(event) => {
            setSetting('focus.ambient_volume', Number(event.target.value)).catch(
              reportFailure('ambient_volume'),
            );
          }}
          className="w-24 accent-(--accent)"
        />
      </label>
    </div>
  );
}
