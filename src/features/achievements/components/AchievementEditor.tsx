import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { criteriaSchema, type Criteria } from '@/domain/achievements/dsl';
import type { EvalResult } from '@/domain/achievements/evaluate';
import {
  ACHIEVEMENT_CATEGORIES,
  RARITIES,
  type Achievement,
  type AchievementCategory,
  type Rarity,
} from '@/domain/achievements/types';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput, Textarea } from '@/ui/Input';
import { Switch } from '@/ui/Switch';
import { cn } from '@/lib/cn';
import { useGoalsSnapshot } from '../../goals/hooks';
import { useSetting } from '../../settings/hooks';
import { useSkillsSnapshot } from '../../skills/hooks';
import { achievementActions } from '../actions';
import { ACHIEVEMENT_ICON_NAMES, ACHIEVEMENT_ICONS } from '../icons';
import { hasEmptyReference } from '../criteriaDefaults';
import { CriteriaBuilder } from './CriteriaBuilder';
import { RarityIcon } from './RarityIcon';

interface AchievementEditorProps {
  /** `undefined`: closed. `null`: a new achievement. */
  editing: Achievement | null | undefined;
  onClose: () => void;
}

interface Draft {
  title: string;
  description: string;
  icon: string;
  rarity: Rarity;
  category: AchievementCategory;
  xp: number | null;
  hidden: boolean;
  goalId: string;
  skillId: string;
  criteria: Criteria;
}

function draftOf(achievement: Achievement | null): Draft {
  return achievement
    ? {
        title: achievement.title,
        description: achievement.description,
        icon: achievement.icon,
        rarity: achievement.rarity,
        category: achievement.category,
        xp: achievement.xpReward,
        hidden: achievement.hidden,
        goalId: achievement.goalId ?? '',
        skillId: achievement.skillId ?? '',
        criteria: achievement.criteria,
      }
    : {
        title: '',
        description: '',
        icon: 'trophy',
        rarity: 'common',
        category: 'custom',
        xp: null,
        hidden: false,
        goalId: '',
        skillId: '',
        criteria: { type: 'metric', metric: 'tasks_completed', gte: 10 },
      };
}

/** A live preview of the rule's current progress. */
function Preview({ criteria }: { criteria: Criteria }): ReactElement | null {
  const { t } = useTranslation('achievements');
  // The result belongs to the rule it was computed for; a newer rule shows nothing until ready.
  const [measured, setMeasured] = useState<{ key: string; result: EvalResult | 'failed' } | null>(
    null,
  );
  const key = useMemo(() => JSON.stringify(criteria), [criteria]);
  const ready = useMemo(
    () => criteriaSchema.safeParse(criteria).success && !hasEmptyReference(criteria),
    [criteria],
  );

  useEffect(() => {
    if (!ready) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      achievementActions
        .preview(criteria)
        .then((result) => {
          if (!cancelled) setMeasured({ key, result });
        })
        .catch(() => {
          if (!cancelled) setMeasured({ key, result: 'failed' });
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [criteria, key, ready]);

  const result = ready && measured?.key === key ? measured.result : null;
  let message: string | null = null;
  if (criteria.type === 'manual') message = t('editor.preview_manual');
  else if (result === 'failed') message = t('editor.preview_failed');
  else if (result?.met === true) message = t('editor.preview_met');
  else if (typeof result?.current === 'number' && typeof result.target === 'number') {
    const group = criteria.type === 'all' || criteria.type === 'any';
    message = group
      ? t('editor.preview_percent', { percent: Math.round((result.progress ?? 0) * 100) })
      : t('editor.preview_progress', {
          current: Math.floor(result.current),
          target: result.target,
        });
  }
  if (!message) return null;
  return (
    <p role="status" className="text-[12px] text-text-muted">
      <span className="text-text-faint">{t('editor.preview')}: </span>
      {message}
    </p>
  );
}

/** Create or edit a user-made achievement: metadata, a criteria builder and a live preview. */
export function AchievementEditor({ editing, onClose }: AchievementEditorProps): ReactElement {
  const open = editing !== undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={editing ? editing.title : ''}
      className="max-h-[88vh] w-[640px] overflow-y-auto"
    >
      {open ? <EditorForm key={editing?.id ?? 'new'} editing={editing} onClose={onClose} /> : null}
    </Dialog>
  );
}

function EditorForm({
  editing,
  onClose,
}: {
  editing: Achievement | null;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation('achievements');
  const byRarity = useSetting('xp.achievement_by_rarity');
  const goals = useGoalsSnapshot();
  const skills = useSkillsSnapshot();
  const [draft, setDraft] = useState<Draft>(() => draftOf(editing));
  const [showIcons, setShowIcons] = useState(false);
  const [busy, setBusy] = useState(false);

  const patch = (change: Partial<Draft>): void => {
    setDraft((current) => ({ ...current, ...change }));
  };

  const xp = draft.xp ?? byRarity[draft.rarity];
  const valid =
    draft.title.trim() !== '' &&
    criteriaSchema.safeParse(draft.criteria).success &&
    !hasEmptyReference(draft.criteria);

  const save = (): void => {
    if (!valid || busy) return;
    setBusy(true);
    const fields = {
      title: draft.title,
      description: draft.description,
      icon: draft.icon,
      rarity: draft.rarity,
      category: draft.category,
      hidden: draft.hidden,
      xpReward: xp,
      goalId: draft.goalId === '' ? null : draft.goalId,
      skillId: draft.skillId === '' ? null : draft.skillId,
    };
    const run = editing
      ? achievementActions.update(editing.id, fields, draft.criteria)
      : achievementActions.create(fields, draft.criteria);
    void run.then((result) => {
      setBusy(false);
      if (result) onClose();
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h2 className="text-[16px] text-text">
        {editing ? t('editor.title_edit') : t('editor.title_new')}
      </h2>

      <div className="flex items-start gap-4">
        <button
          type="button"
          aria-label={t('editor.icon_picker')}
          aria-expanded={showIcons}
          onClick={() => {
            setShowIcons((value) => !value);
          }}
          className="rounded-full outline-offset-2"
        >
          <RarityIcon icon={draft.icon} rarity={draft.rarity} size={56} />
        </button>
        <div className="flex flex-1 flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-text-muted">{t('editor.name')}</span>
            <TextInput
              autoFocus
              value={draft.title}
              maxLength={80}
              onChange={(event) => {
                patch({ title: event.target.value });
              }}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-text-muted">{t('editor.description')}</span>
            <Textarea
              rows={2}
              maxLength={400}
              value={draft.description}
              onChange={(event) => {
                patch({ description: event.target.value });
              }}
            />
          </label>
        </div>
      </div>

      {showIcons ? (
        <div role="listbox" aria-label={t('editor.icon_picker')} className="flex flex-wrap gap-1.5">
          {ACHIEVEMENT_ICON_NAMES.map((name) => {
            const Icon = ACHIEVEMENT_ICONS[name];
            if (!Icon) return null;
            return (
              <button
                key={name}
                type="button"
                role="option"
                aria-selected={draft.icon === name}
                aria-label={name}
                onClick={() => {
                  patch({ icon: name });
                }}
                className={cn(
                  'flex size-8 items-center justify-center rounded-md border text-text-muted hover:bg-bg-hover',
                  draft.icon === name ? 'border-accent text-accent' : 'border-border',
                )}
              >
                <Icon size={16} strokeWidth={1.75} />
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">{t('editor.rarity')}</span>
          <NativeSelect
            value={draft.rarity}
            onChange={(event) => {
              patch({ rarity: event.target.value as Rarity });
            }}
            className="w-full"
          >
            {RARITIES.map((rarity) => (
              <option key={rarity} value={rarity}>
                {t(`rarity.${rarity}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">{t('editor.category')}</span>
          <NativeSelect
            value={draft.category}
            onChange={(event) => {
              patch({ category: event.target.value as AchievementCategory });
            }}
            className="w-full"
          >
            {ACHIEVEMENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {t(`category.${category}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">{t('editor.xp')}</span>
          <TextInput
            type="number"
            min={0}
            max={10000}
            value={xp}
            onChange={(event) => {
              patch({ xp: Math.max(0, Math.floor(Number(event.target.value) || 0)) });
            }}
          />
          <span className="text-[11px] text-text-faint">{t('editor.xp_hint')}</span>
        </label>
        <div className="flex flex-col gap-1">
          <span id="ach-hidden-label" className="text-[12px] text-text-muted">
            {t('editor.hidden')}
          </span>
          <Switch
            aria-labelledby="ach-hidden-label"
            checked={draft.hidden}
            onCheckedChange={(hidden) => {
              patch({ hidden });
            }}
          />
          <span className="text-[11px] text-text-faint">{t('editor.hidden_hint')}</span>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">{t('editor.goal')}</span>
          <NativeSelect
            value={draft.goalId}
            onChange={(event) => {
              patch({ goalId: event.target.value });
            }}
            className="w-full"
          >
            <option value="">{t('editor.no_link')}</option>
            {(goals?.goals ?? []).map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">{t('editor.skill')}</span>
          <NativeSelect
            value={draft.skillId}
            onChange={(event) => {
              patch({ skillId: event.target.value });
            }}
            className="w-full"
          >
            <option value="">{t('editor.no_link')}</option>
            {(skills?.skills ?? []).map((skill) => (
              <option key={skill.id} value={skill.id}>
                {skill.name}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>

      <section aria-label={t('editor.criteria')} className="flex flex-col gap-2">
        <h3 className="text-[12px] font-medium tracking-wider text-text-faint uppercase">
          {t('editor.criteria')}
        </h3>
        <CriteriaBuilder
          value={draft.criteria}
          onChange={(criteria) => {
            patch({ criteria });
          }}
        />
        <Preview criteria={draft.criteria} />
      </section>

      <div className="flex items-center justify-end gap-2">
        {!valid ? (
          <span className="mr-auto text-[12px] text-text-faint">{t('editor.invalid')}</span>
        ) : null}
        <Button onClick={onClose}>{t('editor.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!valid || busy}>
          {t('editor.save')}
        </Button>
      </div>
    </form>
  );
}
