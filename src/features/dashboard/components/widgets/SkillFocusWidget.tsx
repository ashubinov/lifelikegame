import { Link } from '@tanstack/react-router';
import { TrendingUp } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { NativeSelect } from '@/ui/Input';
import { useFormatters } from '@/ui/useFormatters';
import { useSkillsSnapshot } from '../../../skills/hooks';
import { useSkillLevelUps, useWidgetSettings } from '../../hooks';
import { SettingsRow, WidgetEmpty, WidgetLoading } from './parts';

/** What to practise next (the skills that unlock others soonest) and the latest level-ups. */
export function SkillFocusWidget(): ReactElement {
  const { t } = useTranslation('dashboard');
  const f = useFormatters();
  const snapshot = useSkillsSnapshot();
  const levelUps = useSkillLevelUps();
  const [settings] = useWidgetSettings('skill_focus');

  const next = useMemo(() => {
    if (!snapshot) return undefined;
    const names = new Map(snapshot.skills.map((skill) => [skill.id, skill.name]));
    const trees = new Map(snapshot.trees.map((view) => [view.tree.id, view.tree.name]));
    return snapshot.trees
      .flatMap((view) => view.recommendations)
      .sort((a, b) => (a.xpToUnlock ?? Infinity) - (b.xpToUnlock ?? Infinity))
      .slice(0, settings.limit)
      .map((rec) => {
        const skill = snapshot.skills.find((entry) => entry.id === rec.skillId);
        return {
          ...rec,
          name: names.get(rec.skillId) ?? '',
          tree: skill ? (trees.get(skill.treeId) ?? '') : '',
          unlocksName: rec.unlocks[0] ? (names.get(rec.unlocks[0]) ?? null) : null,
        };
      });
  }, [snapshot, settings.limit]);

  if (!next || !levelUps) return <WidgetLoading />;
  if (next.length === 0 && levelUps.length === 0) {
    return (
      <WidgetEmpty text={t('skill_focus.empty')}>
        <Link to="/skills" className="text-[13px] text-accent hover:underline">
          {t('skill_focus.open')}
        </Link>
      </WidgetEmpty>
    );
  }
  return (
    <div className="space-y-3">
      {next.length > 0 ? (
        <section aria-label={t('skill_focus.next')}>
          <h3 className="mb-1 px-1 text-[12px] text-text-faint">{t('skill_focus.next')}</h3>
          <ul>
            {next.map((rec) => (
              <li key={rec.skillId}>
                <Link
                  to="/skills"
                  className="flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-bg-hover"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-text">{rec.name}</span>
                    <span className="block truncate text-[12px] text-text-faint">
                      {rec.unlocksName && rec.xpToUnlock !== null
                        ? t('skill_focus.unlocks', {
                            skill: rec.unlocksName,
                            xp: f.number(rec.xpToUnlock),
                          })
                        : rec.tree}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {levelUps.length > 0 ? (
        <section aria-label={t('skill_focus.level_ups')}>
          <h3 className="mb-1 px-1 text-[12px] text-text-faint">{t('skill_focus.level_ups')}</h3>
          <ul>
            {levelUps.slice(0, 3).map((up) => (
              <li key={up.skillId} className="flex items-center gap-2 px-1 py-1 text-[13px]">
                <TrendingUp
                  size={14}
                  strokeWidth={1.75}
                  className="text-success"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-text">{up.name}</span>
                <span className="tabular text-text-muted">
                  {up.from} → {up.to}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function SkillFocusSettings(): ReactElement {
  const { t } = useTranslation('dashboard');
  const [settings, update] = useWidgetSettings('skill_focus');
  return (
    <SettingsRow label={t('skill_focus.settings.limit')}>
      <NativeSelect
        aria-label={t('skill_focus.settings.limit')}
        value={settings.limit}
        onChange={(event) => {
          update({ limit: Number(event.target.value) });
        }}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </NativeSelect>
    </SettingsRow>
  );
}
