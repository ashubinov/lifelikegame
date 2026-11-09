import { Check, Lock } from 'lucide-react';
import { useState, type CSSProperties, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { CosmeticRow, CosmeticType } from '@/domain/cosmetics/catalog';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { resolveThemeTokens } from '@/domain/theme/resolve';
import { cn } from '@/lib/cn';
import { Avatar } from '@/ui/Avatar';
import { TabBar } from '@/ui/TabBar';
import { useAchievementText } from '../../achievements/hooks';
import { useSetting } from '../../settings/hooks';
import { profileActions } from '../actions';
import { useCosmeticName, useCosmeticState, useCosmetics, useProfile } from '../hooks';

type Tab = 'frames' | 'titles' | 'themes' | 'backgrounds';
const TAB_TYPE: Record<Tab, CosmeticType> = {
  frames: 'frame',
  titles: 'title',
  themes: 'theme',
  backgrounds: 'background',
};

function backgroundCss(asset: Record<string, unknown>): CSSProperties {
  const background = asset.background as Record<string, unknown> | undefined;
  if (background?.type === 'gradient') {
    const stops = (background.stops as { color: string; position: number }[])
      .map((stop) => `${stop.color} ${String(Math.round(stop.position * 100))}%`)
      .join(', ');
    return { background: `linear-gradient(${String(background.angle)}deg, ${stops})` };
  }
  if (background?.type === 'mesh') {
    const [a = '#444', b = '#555', c = '#666'] = background.colors as string[];
    return {
      background: `radial-gradient(circle at 20% 30%, ${a}, transparent 55%), radial-gradient(circle at 80% 70%, ${b}, transparent 55%), ${c}`,
    };
  }
  if (background?.type === 'particles') {
    return {
      background:
        'radial-gradient(circle at 20% 30%, #fff 0 1px, transparent 1.5px), radial-gradient(circle at 70% 60%, #fff 0 1px, transparent 1.5px), radial-gradient(circle at 45% 80%, #fff 0 1px, transparent 1.5px), #14161c',
    };
  }
  return { background: 'var(--bg)' };
}

/** Frames, titles, themes and backgrounds: unlocked ones can be equipped, locked ones say why. */
export function CosmeticsPanel(): ReactElement {
  const { t } = useTranslation('profile');
  const text = useAchievementText();
  const cosmetics = useCosmetics();
  const stateOf = useCosmeticState();
  const cosmeticName = useCosmeticName();
  const profile = useProfile();
  const themeId = useSetting('appearance.theme_id');
  const background = useSetting('appearance.background');
  const [tab, setTab] = useState<Tab>('frames');

  const items = cosmetics.filter((cosmetic) => cosmetic.type === TAB_TYPE[tab]);

  const unlockText = (cosmetic: CosmeticRow): string => {
    const { unlock } = cosmetic;
    if (unlock.type === 'default') return t('cosmetics.unlock_default');
    if (unlock.type === 'level') return t('cosmetics.unlock_level', { level: unlock.gte });
    return t('cosmetics.unlock_achievement', { title: text.titleOfId(unlock.id) });
  };

  const isEquipped = (cosmetic: CosmeticRow): boolean => {
    switch (cosmetic.type) {
      case 'frame':
        return profile?.avatarFrameId === cosmetic.id;
      case 'title':
        return profile?.titleId === cosmetic.id;
      case 'theme':
        return cosmetic.asset.themeId === themeId;
      case 'background':
        return JSON.stringify(cosmetic.asset.background) === JSON.stringify(background);
      case 'accent':
        return false;
    }
  };

  const equip = (cosmetic: CosmeticRow): void => {
    switch (cosmetic.type) {
      case 'frame':
        void profileActions.equipFrame(cosmetic.id);
        break;
      case 'title':
        void profileActions.equipTitle(cosmetic.id);
        break;
      case 'theme':
        void profileActions.equipTheme(cosmetic.id);
        break;
      case 'background':
        void profileActions.equipBackground(cosmetic.id);
        break;
      case 'accent':
        break;
    }
  };

  const name = (cosmetic: CosmeticRow): string => cosmeticName(cosmetic.id);

  return (
    <section aria-labelledby="cosmetics-heading">
      <h2
        id="cosmetics-heading"
        className="mb-3 text-[12px] font-medium tracking-wider text-text-faint uppercase"
      >
        {t('cosmetics.title')}
      </h2>
      <TabBar<Tab>
        aria-label={t('cosmetics.title')}
        idPrefix="cosmetics"
        value={tab}
        onValueChange={setTab}
        tabs={(Object.keys(TAB_TYPE) as Tab[]).map((value) => ({
          value,
          label: t(`cosmetics.tabs.${value}`),
        }))}
        className="mb-4"
      />
      <div
        role="tabpanel"
        id={`cosmetics-panel-${tab}`}
        aria-labelledby={`cosmetics-tab-${tab}`}
        className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3"
      >
        {tab === 'frames' || tab === 'titles' ? (
          <button
            type="button"
            aria-pressed={
              tab === 'frames' ? profile?.avatarFrameId == null : profile?.titleId == null
            }
            onClick={() => {
              void (tab === 'frames'
                ? profileActions.equipFrame(null)
                : profileActions.equipTitle(null));
            }}
            className={cn(
              'flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border bg-bg-elevated p-3 text-[12px] text-text-muted',
              (tab === 'frames' ? profile?.avatarFrameId == null : profile?.titleId == null)
                ? 'border-accent'
                : 'border-border hover:border-border-strong',
            )}
          >
            {tab === 'frames' ? t('cosmetics.none_frame') : t('cosmetics.none_title')}
          </button>
        ) : null}
        {items.map((cosmetic) => {
          const state = stateOf(cosmetic);
          const equipped = isEquipped(cosmetic);
          const themeDef = BUILTIN_THEMES.find((theme) => theme.id === cosmetic.asset.themeId);
          const tokens = themeDef ? resolveThemeTokens(themeDef) : null;
          return (
            <button
              key={cosmetic.id}
              type="button"
              disabled={!state.unlocked}
              aria-pressed={equipped}
              aria-label={`${name(cosmetic)}${state.unlocked ? '' : `, ${t('cosmetics.locked')}`}`}
              onClick={() => {
                equip(cosmetic);
              }}
              className={cn(
                'relative flex min-h-28 flex-col items-center gap-2 rounded-lg border bg-bg-elevated p-3 text-center',
                'disabled:cursor-not-allowed',
                equipped
                  ? 'border-accent ring-1 ring-accent'
                  : 'border-border enabled:hover:border-border-strong',
              )}
            >
              <span
                className={cn(
                  'flex h-10 items-center justify-center',
                  !state.unlocked && 'opacity-40',
                )}
              >
                {cosmetic.type === 'frame' ? (
                  <Avatar name={profile?.displayName ?? ''} size={32} frame={cosmetic.id} />
                ) : null}
                {cosmetic.type === 'title' ? (
                  <span className="text-[14px] text-text">{name(cosmetic)}</span>
                ) : null}
                {cosmetic.type === 'theme' && tokens ? (
                  <span
                    aria-hidden="true"
                    style={{ background: tokens.bg, borderColor: tokens.border }}
                    className="flex h-8 w-16 items-center justify-center gap-1 rounded-md border"
                  >
                    <span style={{ background: tokens.accent }} className="size-3 rounded-full" />
                    <span
                      style={{ background: tokens['bg-elevated'] }}
                      className="h-3 w-6 rounded-sm"
                    />
                  </span>
                ) : null}
                {cosmetic.type === 'background' ? (
                  <span
                    aria-hidden="true"
                    style={backgroundCss(cosmetic.asset)}
                    className="h-8 w-16 rounded-md border border-border"
                  />
                ) : null}
              </span>
              {cosmetic.type !== 'title' ? (
                <span className="text-[13px] text-text">{name(cosmetic)}</span>
              ) : null}
              <span className="flex items-center gap-1 text-[11px] text-text-faint">
                {!state.unlocked ? <Lock size={11} strokeWidth={1.75} aria-hidden="true" /> : null}
                {equipped ? (
                  <span className="flex items-center gap-1 text-accent">
                    <Check size={11} strokeWidth={1.75} aria-hidden="true" />
                    {t('cosmetics.equipped')}
                  </span>
                ) : state.via === 'setting' ? (
                  t('cosmetics.unlock_setting')
                ) : state.unlocked ? (
                  cosmetic.unlock.type === 'level' ? (
                    t('cosmetics.unlocked_by_level', { level: cosmetic.unlock.gte })
                  ) : (
                    t('cosmetics.equip')
                  )
                ) : (
                  unlockText(cosmetic)
                )}
              </span>
            </button>
          );
        })}
      </div>
      {tab === 'backgrounds' ? (
        <p className="mt-3 text-[12px] text-text-faint">{t('cosmetics.background_note')}</p>
      ) : null}
    </section>
  );
}
