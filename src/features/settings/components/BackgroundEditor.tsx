import { Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BACKGROUND_POSITIONS,
  BACKGROUND_TYPES,
  defaultBackground,
  type BackgroundSetting,
  type BackgroundType,
} from '@/domain/theme/background';
import { backgroundFiles } from '@/services/backgroundFiles';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { NativeSelect } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Slider } from '@/ui/Slider';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast/toastStore';
import { useSettingBinding } from '../hooks';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp,.avif';
const VIDEO_ACCEPT = '.mp4,.webm';
const MAX_FILE_BYTES = 120 * 1024 * 1024;

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function deleteFile(name: string): void {
  backgroundFiles.remove(name).catch((error: unknown) => {
    logger.warn('removing the old background file failed', error);
  });
}

function ColorList({
  colors,
  min,
  max,
  onChange,
  label,
}: {
  colors: readonly string[];
  min: number;
  max: number;
  onChange: (colors: string[]) => void;
  label: (index: number) => string;
}): ReactElement {
  const { t } = useTranslation('settings');
  return (
    <span className="flex flex-wrap items-center gap-2">
      {colors.map((color, index) => (
        <span key={index} className="flex items-center gap-1">
          <input
            type="color"
            value={color}
            aria-label={label(index)}
            onChange={(event) => {
              const next = [...colors];
              next[index] = event.target.value.toUpperCase();
              onChange(next);
            }}
            className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent"
          />
          {colors.length > min ? (
            <IconButton
              size="sm"
              label={t('appearance.background.remove_color')}
              icon={<Trash2 size={12} strokeWidth={1.75} />}
              onClick={() => {
                onChange(colors.filter((_, i) => i !== index));
              }}
            />
          ) : null}
        </span>
      ))}
      {colors.length < max ? (
        <IconButton
          size="sm"
          label={t('appearance.background.add_color')}
          icon={<Plus size={12} strokeWidth={1.75} />}
          onClick={() => {
            onChange([...colors, colors[colors.length - 1] ?? '#808080']);
          }}
        />
      ) : null}
    </span>
  );
}

/** Settings → Внешний вид → Фон (docs/03-design-system.md §8). */
export function BackgroundEditor(): ReactElement {
  const { t } = useTranslation('settings');
  const binding = useSettingBinding('appearance.background');
  const background = binding.value;
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const save = (next: BackgroundSetting): void => {
    binding.set(next).catch(reportFailure('appearance.background'));
  };

  const switchType = (type: BackgroundType): void => {
    if (type === background.type) return;
    if (background.type === 'image' || background.type === 'video') deleteFile(background.path);
    save(defaultBackground(type, cssVar('--accent', '#7C8CFF'), cssVar('--bg', '#0E0F11')));
  };

  const pickFile = (file: File | undefined): void => {
    if (!file || (background.type !== 'image' && background.type !== 'video')) return;
    if (file.size > MAX_FILE_BYTES) {
      toast.error(t('appearance.background.too_large'));
      return;
    }
    if (!backgroundFiles.available()) {
      toast.error(t('appearance.background.desktop_only'));
      return;
    }
    setUploading(true);
    const previous = background.path;
    backgroundFiles
      .save(file)
      .then((path) => {
        save({ ...background, path });
        deleteFile(previous);
      })
      .catch((error: unknown) => {
        logger.error('saving the background file failed', error);
        toast.error(t('appearance.background.upload_failed'));
      })
      .finally(() => {
        setUploading(false);
      });
  };

  return (
    <>
      <SettingRow
        stacked
        label={t('appearance.background.label')}
        description={t('appearance.background.description')}
        keywords="фон background wallpaper обои градиент частицы видео"
        canReset={!binding.isDefault}
        onReset={() => {
          if (background.type === 'image' || background.type === 'video') {
            deleteFile(background.path);
          }
          binding.reset().catch(reportFailure('appearance.background'));
        }}
      >
        {() => (
          <SegmentedControl<BackgroundType>
            aria-label={t('appearance.background.label')}
            value={background.type}
            onValueChange={switchType}
            options={BACKGROUND_TYPES.map((type) => ({
              value: type,
              label: t(`appearance.background.types.${type}`),
            }))}
          />
        )}
      </SettingRow>

      {background.type === 'gradient' ? (
        <>
          <SettingRow label={t('appearance.background.colors')}>
            {() => (
              <ColorList
                colors={background.stops.map((stop) => stop.color)}
                min={2}
                max={4}
                label={(index) => t('appearance.background.color_n', { n: index + 1 })}
                onChange={(colors) => {
                  save({
                    ...background,
                    stops: colors.map((color, index) => ({
                      color,
                      position: colors.length === 1 ? 0 : index / (colors.length - 1),
                    })),
                  });
                }}
              />
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.angle')}>
            {(labelId) => (
              <Slider
                aria-labelledby={labelId}
                value={background.angle}
                min={0}
                max={360}
                step={5}
                format={(v) => `${String(v)}°`}
                onCommit={(angle) => {
                  save({ ...background, angle });
                }}
              />
            )}
          </SettingRow>
          <SettingRow
            label={t('appearance.background.animated')}
            description={t('appearance.background.animated_hint')}
          >
            {(labelId) => (
              <Switch
                aria-labelledby={labelId}
                checked={background.animated}
                onCheckedChange={(animated) => {
                  save({ ...background, animated });
                }}
              />
            )}
          </SettingRow>
        </>
      ) : null}

      {background.type === 'mesh' ? (
        <>
          <SettingRow label={t('appearance.background.colors')}>
            {() => (
              <ColorList
                colors={background.colors}
                min={2}
                max={5}
                label={(index) => t('appearance.background.color_n', { n: index + 1 })}
                onChange={(colors) => {
                  save({ ...background, colors });
                }}
              />
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.speed')}>
            {(labelId) => (
              <Slider
                aria-labelledby={labelId}
                value={Math.round(background.speed * 100)}
                min={0}
                max={100}
                step={5}
                format={(v) => `${String(v)} %`}
                onCommit={(v) => {
                  save({ ...background, speed: v / 100 });
                }}
              />
            )}
          </SettingRow>
        </>
      ) : null}

      {background.type === 'particles' ? (
        <>
          <SettingRow label={t('appearance.background.density')}>
            {(labelId) => (
              <Slider
                aria-labelledby={labelId}
                value={Math.round(background.density * 100)}
                min={0}
                max={100}
                step={5}
                format={(v) => `${String(v)} %`}
                onCommit={(v) => {
                  save({ ...background, density: v / 100 });
                }}
              />
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.speed')}>
            {(labelId) => (
              <Slider
                aria-labelledby={labelId}
                value={Math.round(background.speed * 100)}
                min={0}
                max={100}
                step={5}
                format={(v) => `${String(v)} %`}
                onCommit={(v) => {
                  save({ ...background, speed: v / 100 });
                }}
              />
            )}
          </SettingRow>
        </>
      ) : null}

      {background.type === 'image' || background.type === 'video' ? (
        <>
          <SettingRow
            label={t(`appearance.background.file_${background.type}`)}
            description={
              background.path
                ? t('appearance.background.file_set')
                : t('appearance.background.file_missing')
            }
          >
            {() => (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept={background.type === 'image' ? IMAGE_ACCEPT : VIDEO_ACCEPT}
                  className="hidden"
                  onChange={(event) => {
                    pickFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <Button
                  disabled={uploading}
                  onClick={() => {
                    fileInput.current?.click();
                  }}
                >
                  <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('appearance.background.choose_file')}
                </Button>
              </>
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.blur')}>
            {(labelId) => (
              <Slider
                aria-labelledby={labelId}
                value={background.blur}
                min={0}
                max={40}
                format={(v) => `${String(v)} px`}
                onCommit={(blur) => {
                  save({ ...background, blur });
                }}
              />
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.dim')}>
            {(labelId) => (
              <Slider
                aria-labelledby={labelId}
                value={background.dim}
                min={0}
                max={80}
                format={(v) => `${String(v)} %`}
                onCommit={(dim) => {
                  save({ ...background, dim });
                }}
              />
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.fit')}>
            {(labelId) => (
              <NativeSelect
                aria-labelledby={labelId}
                value={background.fit}
                onChange={(event) => {
                  save({ ...background, fit: event.target.value as typeof background.fit });
                }}
              >
                {(['cover', 'contain', 'fill'] as const).map((fit) => (
                  <option key={fit} value={fit}>
                    {t(`appearance.background.fits.${fit}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </SettingRow>
          <SettingRow label={t('appearance.background.position')}>
            {(labelId) => (
              <NativeSelect
                aria-labelledby={labelId}
                value={background.position}
                onChange={(event) => {
                  save({ ...background, position: event.target.value });
                }}
              >
                {BACKGROUND_POSITIONS.map((position) => (
                  <option key={position} value={position}>
                    {t(`appearance.background.positions.${position}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </SettingRow>
          {background.type === 'video' ? (
            <SettingRow
              label={t('appearance.background.save_power')}
              description={t('appearance.background.save_power_hint')}
            >
              {(labelId) => (
                <Switch
                  aria-labelledby={labelId}
                  checked={background.pauseWhenUnfocused}
                  onCheckedChange={(pauseWhenUnfocused) => {
                    save({ ...background, pauseWhenUnfocused });
                  }}
                />
              )}
            </SettingRow>
          ) : null}
        </>
      ) : null}
    </>
  );
}
