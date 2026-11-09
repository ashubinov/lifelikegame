import { Camera, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import Cropper from 'react-easy-crop';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { logger } from '@/services/logger';
import { useSetting } from '../../settings/hooks';
import { profileActions } from '../actions';
import {
  AvatarSourceProblem,
  cropToAvatar,
  keepAnimatedGif,
  loadAvatarSource,
  type CropArea,
  type LoadedSource,
} from '../avatarImage';
import { useProfile } from '../hooks';

type ProblemKey = 'too_large' | 'unsupported' | 'failed';

interface AvatarEditorProps {
  /** Show only the upload button (onboarding), without "remove". */
  compact?: boolean;
}

/**
 * Upload → crop (circle mask, zoom, pan) → store as a 512×512 webp. An animated GIF is kept as
 * it is when `profile.animated_avatar` is on; otherwise its first frame is cropped like any image.
 */
export function AvatarEditor({ compact = false }: AvatarEditorProps): ReactElement {
  const { t } = useTranslation('profile');
  const profile = useProfile();
  const animatedSetting = useSetting('profile.animated_avatar');
  const fileInput = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<LoadedSource | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<CropArea | null>(null);
  const [problem, setProblem] = useState<ProblemKey | null>(null);
  const [busy, setBusy] = useState(false);

  const close = (): void => {
    setSource(null);
  };

  // Release the object URL when the dialog closes or another picture is chosen.
  useEffect(() => {
    const url = source?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);

  const keepGif = source?.animated === true && animatedSetting;

  const onPick = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setProblem(null);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setArea(null);
      setSource(await loadAvatarSource(file));
    } catch (error) {
      setProblem(error instanceof AvatarSourceProblem ? error.code : 'failed');
    }
  };

  const save = async (): Promise<void> => {
    if (!source || busy) return;
    setBusy(true);
    try {
      const encoded = keepGif
        ? keepAnimatedGif(source)
        : area
          ? await cropToAvatar(source, area)
          : null;
      if (!encoded) return;
      await profileActions.setAvatar(encoded);
      close();
    } catch (error) {
      logger.warn('avatar save failed', error);
      setProblem(error instanceof AvatarSourceProblem ? error.code : 'failed');
      close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="sr-only"
          tabIndex={-1}
          aria-label={t('avatar.upload')}
          data-testid="avatar-file"
          onChange={(event) => {
            void onPick(event);
          }}
        />
        <Button
          onClick={() => {
            fileInput.current?.click();
          }}
        >
          <Camera size={14} strokeWidth={1.75} aria-hidden="true" />
          {profile?.avatarPath ? t('avatar.change') : t('avatar.upload')}
        </Button>
        {!compact && profile?.avatarPath ? (
          <Button
            variant="ghost"
            onClick={() => {
              void profileActions.clearAvatar();
            }}
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('avatar.remove')}
          </Button>
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="text-[12px] text-danger">
          {t(`avatar.errors.${problem}`)}
        </p>
      ) : null}

      <Dialog
        open={source !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={t('avatar.crop_title')}
        description={t('avatar.crop_hint')}
        showTitle
        className="w-[420px]"
      >
        {source ? (
          <div className="flex flex-col gap-3">
            {keepGif ? (
              <img
                src={source.url}
                alt=""
                className="mx-auto size-56 rounded-full bg-bg-sunken object-cover"
              />
            ) : (
              <div className="relative h-72 overflow-hidden rounded-lg bg-bg-sunken">
                <Cropper
                  image={source.url}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  cropShape="round"
                  showGrid={false}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(_, pixels) => {
                    setArea(pixels);
                  }}
                />
              </div>
            )}
            {!keepGif ? (
              <label className="flex items-center gap-3 text-[12px] text-text-muted">
                {t('avatar.zoom')}
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.05}
                  value={zoom}
                  onChange={(event) => {
                    setZoom(Number(event.target.value));
                  }}
                  className="flex-1 accent-(--accent)"
                />
              </label>
            ) : null}
            {source.animated ? (
              <p className="text-[12px] text-text-muted">
                {keepGif ? t('avatar.animated_kept') : t('avatar.animated_flat')}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button onClick={close}>{t('avatar.cancel')}</Button>
              <Button
                variant="primary"
                disabled={busy || (!keepGif && area === null)}
                onClick={() => {
                  void save();
                }}
              >
                {t('avatar.save')}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
