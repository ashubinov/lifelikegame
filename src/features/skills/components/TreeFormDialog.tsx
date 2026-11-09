import { useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { SkillTree } from '@/domain/skills/types';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput, Textarea } from '@/ui/Input';
import { useLinkableGoals } from '../../goals/hooks';
import { setSetting } from '../../settings/actions';
import { skillActions } from '../actions';
import { SKILL_COLORS, SKILL_ICON_NAMES } from '../icons';
import { SkillIcon } from '../SkillIcon';
import { useSkillsUi, type TreeFormTarget } from '../store';
import { useSkillsSnapshot } from '../hooks';

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Opens when `treeForm` is set in the Skills UI store (new empty tree, edit a tree). */
export function TreeFormDialog(): ReactElement {
  const form = useSkillsUi((state) => state.treeForm);
  const close = useSkillsUi((state) => state.closeTreeForm);
  const { t } = useTranslation('skills');
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={form?.mode === 'edit' ? t('tree_form.title_edit') : t('tree_form.title_create')}
      showTitle
      className="max-h-[90vh] w-[480px] overflow-y-auto"
    >
      {form ? <TreeFormLoader target={form} onClose={close} /> : null}
    </Dialog>
  );
}

function TreeFormLoader({
  target,
  onClose,
}: {
  target: TreeFormTarget;
  onClose: () => void;
}): ReactElement | null {
  const snapshot = useSkillsSnapshot();
  if (target.mode === 'edit') {
    const tree = snapshot?.trees.find((view) => view.tree.id === target.treeId)?.tree;
    if (!tree) return null;
    return <TreeForm tree={tree} onClose={onClose} />;
  }
  return <TreeForm tree={null} onClose={onClose} />;
}

function TreeForm({
  tree,
  onClose,
}: {
  tree: SkillTree | null;
  onClose: () => void;
}): ReactElement {
  const { t } = useTranslation(['skills', 'common']);
  const goals = useLinkableGoals();
  const select = useSkillsUi((state) => state.select);
  const [name, setName] = useState(tree?.name ?? '');
  const [description, setDescription] = useState(tree?.description ?? '');
  const [icon, setIcon] = useState<string>(tree?.icon ?? 'network');
  const [color, setColor] = useState<string>(tree?.color ?? SKILL_COLORS[0]);
  const [goalId, setGoalId] = useState<string | null>(tree?.goalId ?? null);
  const [busy, setBusy] = useState(false);
  const valid = name.trim() !== '' && !busy;

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const values = {
      name,
      description: description.trim() === '' ? null : description,
      icon,
      color,
      goalId,
    };
    if (tree) {
      const updated = await skillActions.updateTree(tree.id, values);
      setBusy(false);
      if (updated) onClose();
      return;
    }
    const created = await skillActions.createTree(values);
    setBusy(false);
    if (!created) return;
    select(null);
    onClose();
    await setSetting('skills.selected_tree', created.id).catch(() => undefined);
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      <Field label={t('skills:tree_form.name')}>
        <TextInput
          autoFocus
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          placeholder={t('skills:tree_form.name_placeholder')}
          maxLength={120}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-text-muted">{t('skills:tree_form.icon')}</span>
        <div
          className="flex flex-wrap gap-1"
          role="radiogroup"
          aria-label={t('skills:tree_form.icon')}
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
          aria-label={t('skills:tree_form.color')}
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

      <Field label={t('skills:tree_form.goal')}>
        <NativeSelect
          value={goalId ?? ''}
          onChange={(event) => {
            setGoalId(event.target.value === '' ? null : event.target.value);
          }}
          className="w-full"
        >
          <option value="">{t('skills:tree_form.no_goal')}</option>
          {goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <Field label={t('skills:tree_form.description')}>
        <Textarea
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          rows={2}
        />
      </Field>

      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid}>
          {tree ? t('skills:tree_form.save') : t('skills:tree_form.create')}
        </Button>
      </div>
    </form>
  );
}
