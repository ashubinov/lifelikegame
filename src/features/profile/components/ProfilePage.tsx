import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { nextLevelUnlock } from '@/domain/cosmetics/catalog';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput, Textarea } from '@/ui/Input';
import { MiniLineChart } from '@/ui/MiniCharts';
import { useFormatters } from '@/ui/useFormatters';
import { XPBar } from '@/ui/XPBar';
import { RarityIcon } from '../../achievements/components/RarityIcon';
import { useAchievements, useAchievementText } from '../../achievements/hooks';
import { useProgress } from '../../gamification/hooks';
import { profileActions } from '../actions';
import {
  useCosmeticName,
  useCosmeticState,
  useCosmetics,
  useLevelHistory,
  useProfile,
} from '../hooks';
import { AvatarEditor } from './AvatarEditor';
import { CosmeticsPanel } from './CosmeticsPanel';
import { ProfileAvatar } from './ProfileAvatar';

function Block({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}): ReactElement {
  return (
    <section className="mb-6 rounded-lg border border-border bg-bg-elevated p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[12px] font-medium tracking-wider text-text-faint uppercase">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function EditProfile({ onClose }: { onClose: () => void }): ReactElement {
  const { t } = useTranslation('profile');
  const profile = useProfile();
  const [name, setName] = useState(profile?.displayName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void profileActions.update({ displayName: name, bio }).then(onClose);
      }}
    >
      <h2 className="text-[16px] text-text">{t('edit.open')}</h2>
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-text-muted">{t('edit.name')}</span>
        <TextInput
          autoFocus
          value={name}
          maxLength={60}
          placeholder={t('edit.name_placeholder')}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-text-muted">{t('edit.bio')}</span>
        <Textarea
          rows={3}
          maxLength={2000}
          value={bio}
          placeholder={t('edit.bio_placeholder')}
          onChange={(event) => {
            setBio(event.target.value);
          }}
        />
      </label>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t('edit.cancel')}</Button>
        <Button type="submit" variant="primary">
          {t('edit.save')}
        </Button>
      </div>
    </form>
  );
}

/** The profile page (docs/features/profile-and-onboarding.md "Profile page"). */
export function ProfilePage(): ReactElement {
  const { t } = useTranslation(['profile', 'common', 'gamification']);
  const f = useFormatters();
  const text = useAchievementText();
  const profile = useProfile();
  const progress = useProgress();
  const achievements = useAchievements();
  const cosmetics = useCosmetics();
  const stateOf = useCosmeticState();
  const [editing, setEditing] = useState(false);

  const stats = useQuery({
    queryKey: ['profile', 'stats'],
    queryFn: () => profileActions.lifetimeStats(),
  }).data;
  const history = useLevelHistory();
  const cosmeticName = useCosmeticName();

  const name = profile?.displayName.trim() ? profile.displayName : t('profile:player');
  const level = progress?.level;
  const titles = cosmetics.filter((c) => c.type === 'title' && stateOf(c).unlocked);
  const showcase = (profile?.showcaseAchievementIds ?? [])
    .map((id) => achievements?.find((a) => a.id === id))
    .filter((a) => a !== undefined);
  const next = level ? nextLevelUnlock(level.level) : null;

  const statRows: [string, string][] = stats
    ? [
        [t('profile:stats.total_xp'), f.number(stats.totalXp)],
        [t('profile:stats.tasks_done'), f.number(stats.tasksDone)],
        [t('profile:stats.goals_completed'), f.number(stats.goalsCompleted)],
        [t('profile:stats.best_streak'), f.number(stats.bestStreak)],
        [t('profile:stats.focus_hours'), f.number(stats.focusHours)],
        [t('profile:stats.skills_mastered'), f.number(stats.skillsMastered)],
        [t('profile:stats.notes_written'), f.number(stats.notesWritten)],
        [
          t('profile:stats.achievements'),
          `${f.number(stats.achievementsUnlocked)} / ${f.number(stats.achievementsTotal)}`,
        ],
      ]
    : [];

  return (
    <div>
      <h1 className="sr-only">{t('profile:title')}</h1>

      <section className="mb-6 flex flex-wrap items-center gap-6 rounded-lg border border-border bg-bg-elevated p-6">
        <ProfileAvatar size={96} />
        <div className="min-w-60 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[24px] text-text">{name}</h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(true);
              }}
            >
              <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
              {t('profile:edit.open')}
            </Button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-text-muted">
            <NativeSelect
              aria-label={t('profile:cosmetics.tabs.titles')}
              value={profile?.titleId ?? ''}
              onChange={(event) => {
                void profileActions.equipTitle(
                  event.target.value === '' ? null : event.target.value,
                );
              }}
              className="h-7 min-w-40"
            >
              <option value="">{t('profile:no_title')}</option>
              {titles.map((title) => (
                <option key={title.id} value={title.id}>
                  {cosmeticName(title.id)}
                </option>
              ))}
            </NativeSelect>
            {profile ? (
              <span>{t('profile:member_since', { date: f.timestampDate(profile.createdAt) })}</span>
            ) : null}
          </div>
          {level ? (
            <div className="mt-3 max-w-md">
              <div className="mb-1 flex justify-between text-[13px]">
                <span className="text-text">{t('profile:level', { level: level.level })}</span>
                <span className="tabular text-text-muted">
                  {t('profile:xp_progress', {
                    current: f.number(level.xpIntoLevel),
                    total: f.number(level.xpForNext),
                  })}
                </span>
              </div>
              <XPBar value={level.progress01} label={t('gamification:xp_bar_label')} />
            </div>
          ) : null}
          {profile?.bio ? (
            <p className="mt-3 max-w-xl text-[13px] whitespace-pre-line text-text-muted">
              {profile.bio}
            </p>
          ) : null}
          <div className="mt-4">
            <AvatarEditor />
          </div>
        </div>
      </section>

      <Block
        title={t('profile:showcase.title')}
        aside={
          <span className="tabular text-[12px] text-text-faint">
            {t('profile:showcase.count', { count: showcase.length, max: 6 })}
          </span>
        }
      >
        {showcase.length === 0 ? (
          <p className="text-[13px] text-text-muted">
            {t('profile:showcase.empty')}{' '}
            <Link to="/achievements" className="text-accent hover:underline">
              {t('profile:showcase.open_gallery')}
            </Link>
          </p>
        ) : (
          <ul className="flex flex-wrap gap-4">
            {showcase.map((achievement) => (
              <li key={achievement.id} className="flex w-44 items-center gap-3">
                <RarityIcon icon={achievement.icon} rarity={achievement.rarity} size={40} />
                <span className="min-w-0 text-[13px] text-text">
                  <span className="block truncate">{text.title(achievement)}</span>
                  <span
                    className="block text-[11px]"
                    style={{ color: `var(--rarity-${achievement.rarity})` }}
                  >
                    {achievement.unlockedAt ? f.timestampDate(achievement.unlockedAt) : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title={t('profile:stats.title')}>
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
          {statRows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[12px] text-text-muted">{label}</dt>
              <dd className="tabular text-[20px] text-text">{value}</dd>
            </div>
          ))}
        </dl>
      </Block>

      <Block title={t('profile:cosmetics.title')}>
        <CosmeticsPanel />
      </Block>

      <Block title={t('profile:history.title')}>
        {history && history.length > 1 ? (
          <MiniLineChart
            label={t('profile:history.title')}
            points={history.map((entry) => ({
              x: new Date(entry.reachedAt).getTime(),
              y: entry.level,
            }))}
          />
        ) : (
          <p className="text-[13px] text-text-muted">{t('profile:history.empty')}</p>
        )}
        <p className="mt-3 text-[13px] text-text-muted">
          {next
            ? t('profile:next_unlock', {
                level: next.level,
                names: next.cosmetics.map((c) => cosmeticName(c.id)).join(', '),
              })
            : t('profile:no_next_unlock')}
        </p>
      </Block>

      <Dialog
        open={editing}
        onOpenChange={setEditing}
        title={t('profile:edit.open')}
        className="w-[440px]"
      >
        {editing ? (
          <EditProfile
            onClose={() => {
              setEditing(false);
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
