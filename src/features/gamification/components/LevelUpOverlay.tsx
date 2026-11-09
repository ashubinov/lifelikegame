import { useEffect, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { useCosmeticName } from '../../profile/hooks';
import { useSetting } from '../../settings/hooks';
import { useLevelUpStore } from '../levelUpStore';

/** How long the overlay stays before dismissing itself (design system §7). */
export const LEVEL_UP_AUTO_DISMISS_MS = 4000;

/**
 * The level-up moment: a blurred backdrop, the number changing from N to N+1, a thin ring burst
 * in the accent colour and one "Continue" button. Intensity follows `appearance.celebration`
 * (the "off" case never reaches this component — it gets a toast instead).
 */
export function LevelUpOverlay(): ReactElement {
  const { t } = useTranslation('gamification');
  const cosmeticName = useCosmeticName();
  const celebration = useSetting('appearance.celebration');
  const current = useLevelUpStore((state) => state.queue[0]);
  const dismiss = useLevelUpStore((state) => state.dismiss);

  useEffect(() => {
    if (!current) return undefined;
    const timer = setTimeout(dismiss, LEVEL_UP_AUTO_DISMISS_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [current, dismiss]);

  return (
    <Dialog
      open={current !== undefined}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
      title={t('level_up.dialog_label')}
      className="w-[340px] overflow-visible text-center"
      overlayClassName="bg-black/60 backdrop-blur-[6px]"
    >
      {current ? (
        <div className="relative flex flex-col items-center gap-1 pt-4 pb-1">
          <div className="relative flex size-28 items-center justify-center" aria-hidden="true">
            {(celebration === 'full' ? [0, 1, 2] : [0]).map((index) => (
              <span
                key={index}
                className="ring-burst absolute inset-0 rounded-full border border-accent"
                style={{ animationDelay: `${String(index * 180)}ms` }}
              />
            ))}
            <span className="absolute inset-3 rounded-full border border-border-strong" />
            <span className="level-old tabular absolute text-[40px] font-semibold text-text">
              {current.from}
            </span>
            <span className="level-new tabular absolute text-[40px] font-semibold text-accent">
              {current.to}
            </span>
          </div>
          <p className="mt-2 text-[12px] font-medium tracking-wider text-text-faint uppercase">
            {t('level_up.title')}
          </p>
          <p className="text-[15px] text-text">{t('level_up.reached', { level: current.to })}</p>

          {current.cosmeticIds.length > 0 ? (
            <div className="mt-3 w-full border-t border-border pt-3 text-[12px] text-text-muted">
              <p className="mb-1 text-text-faint">{t('level_up.unlocked')}</p>
              <ul>
                {current.cosmeticIds.map((id) => (
                  <li key={id}>{cosmeticName(id)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <Button variant="primary" autoFocus onClick={dismiss} className="mt-4 w-full">
            {t('level_up.continue')}
          </Button>
        </div>
      ) : null}
    </Dialog>
  );
}
