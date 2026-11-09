import { useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_MAX_LEVEL, MAX_SKILL_LEVEL, type Skill } from '@/domain/skills/types';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextInput, Textarea } from '@/ui/Input';
import { skillActions } from '../actions';
import { useSkillsSnapshot } from '../hooks';
import { SKILL_COLORS, SKILL_ICON_NAMES } from '../icons';
import { SkillIcon } from '../SkillIcon';
import { useSkillsUi, type SkillFormTarget } from '../store';

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Opens when `skillForm` is set in the Skills UI store (new skill, "add child", edit). */
export function SkillFormDialog(): ReactElement {
  const form = useSkillsUi((state) => state.skillForm);
  const close = useSkillsUi((state) => state.closeSkillForm);
  const { t } = useTranslation('skills');
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={form?.mode === 'edit' ? t('skill_form.title_edit') : t('skill_form.title_create')}
      showTitle
      className="max-h-[90vh] w-[500px] overflow-y-auto"
    >
      {form ? <SkillFormLoader target={form} onClose={close} /> : null}
    </Dialog>
  );
}

function SkillFormLoader({
  target,
  onClose,
}: {
  target: SkillFormTarget;
  onClose: () => void;
}): ReactElement | null {
  const snapshot = useSkillsSnapshot();
  if (target.mode === 'edit') {
    const skill = snapshot?.skills.find((candidate) => candidate.id === target.skillId);
    if (!skill) return null;
    return <SkillForm skill={skill} treeId={skill.treeId} parentId={null} onClose={onClose} />;
  }
  const parent = target.parentSkillId
    ? snapshot?.skills.find((candidate) => candidate.id === target.parentSkillId)
    : undefined;
  return (
    <SkillForm
      skill={null}
      treeId={target.treeId}
      parentId={parent?.id ?? null}
      parentName={parent?.name}
      onClose={onClose}
    />
  );
}

function SkillForm({
  skill,
  treeId,
  parentId,
  parentName,
  onClose,
}: {
  skill: Skill | null;
  treeId: string;
  parentId: string | null;
  parentName?: string;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['skills', 'common']);
  const select = useSkillsUi((state) => state.select);
  const [name, setName] = useState(skill?.name ?? '');
  const [description, setDescription] = useState(skill?.description ?? '');
  const [criteria, setCriteria] = useState(skill?.masteryCriteria ?? '');
  const [icon, setIcon] = useState<string>(skill?.icon ?? 'star');
  const [color, setColor] = useState<string>(skill?.color ?? SKILL_COLORS[0]);
  const [maxLevel, setMaxLevel] = useState(String(skill?.maxLevel ?? DEFAULT_MAX_LEVEL));
  const [busy, setBusy] = useState(false);

  const level = Math.round(Number(maxLevel));
  const levelValid = Number.isFinite(level) && level >= 1 && level <= MAX_SKILL_LEVEL;
  const valid = name.trim() !== '' && levelValid && !busy;

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const values = {
      name,
      description: description.trim() === '' ? null : description,
      masteryCriteria: criteria.trim() === '' ? null : criteria,
      icon,
      color,
      maxLevel: level,
    };
    if (skill) {
      const updated = await skillActions.updateSkill(skill.id, values);
      setBusy(false);
      if (updated) onClose();
      return;
    }
    const created = await skillActions.createSkill(
      treeId,
      values,
      parentId ? { prerequisite: { fromSkillId: parentId } } : undefined,
    );
    setBusy(false);
    if (!created) return;
    select(created.id);
    onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      {parentName ? (
        <p className="-mt-1 text-[12px] text-text-muted">
          {t('skills:skill_form.child_of', { name: parentName })}
        </p>
      ) : null}
      <Field label={t('skills:skill_form.name')}>
        <TextInput
          autoFocus
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          placeholder={t('skills:skill_form.name_placeholder')}
          maxLength={120}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('skills:skill_form.icon')}</span>
        <div
          className="flex flex-wrap gap-1"
          role="radiogroup"
          aria-label={t('skills:skill_form.icon')}
        >
          {SKILL_ICON_NAMES.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={icon === value}
              aria-label={value}
              onClick={() => {
                setIcon(value);
              }}
              className={cn(
                'rounded-md p-0.5 outline-offset-2',
                icon === value ? 'ring-2 ring-accent' : 'hover:bg-bg-hover',
              )}
            >
              <SkillIcon name={value} color={color} size={26} />
            </button>
          ))}
        </div>
        <div
          className="mt-1 flex gap-1.5"
          role="radiogroup"
          aria-label={t('skills:skill_form.color')}
        >
          {SKILL_COLORS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={color === value}
              aria-label={value}
              onClick={() => {
                setColor(value);
              }}
              style={{ backgroundColor: value }}
              className={cn(
                'size-5 rounded-full outline-offset-2',
                color === value && 'ring-2 ring-text ring-offset-2 ring-offset-bg-overlay',
              )}
            />
          ))}
        </div>
      </div>

      <Field label={t('skills:skill_form.max_level')}>
        <span className="flex items-center gap-2">
          <TextInput
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_SKILL_LEVEL}
            value={maxLevel}
            aria-invalid={!levelValid}
            onChange={(event) => {
              setMaxLevel(event.target.value);
            }}
            className="tabular w-24 text-right"
          />
          <span className="text-[12px] text-text-faint">
            {t('skills:skill_form.max_level_hint')}
          </span>
        </span>
      </Field>

      <Field label={t('skills:skill_form.description')}>
        <Textarea
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          rows={2}
        />
      </Field>
      <Field label={t('skills:skill_form.criteria')}>
        <Textarea
          value={criteria}
          onChange={(event) => {
            setCriteria(event.target.value);
          }}
          placeholder={t('skills:skill_form.criteria_placeholder')}
          rows={2}
        />
      </Field>

      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid}>
          {skill ? t('skills:skill_form.save') : t('skills:skill_form.create')}
        </Button>
      </div>
    </form>
  );
}
