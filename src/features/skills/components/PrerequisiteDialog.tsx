import { useMemo, useState, type ReactElement, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { descendantsOf } from '@/domain/skills/graph';
import type { Skill } from '@/domain/skills/types';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { NativeSelect, TextInput } from '@/ui/Input';
import { skillActions } from '../actions';
import { useSkillsSnapshot } from '../hooks';
import { useSkillsUi } from '../store';

/** "Add prerequisite" for a skill: pick the skill it requires and the level that unlocks it. */
export function PrerequisiteDialog(): ReactElement {
  const { t } = useTranslation('skills');
  const skillId = useSkillsUi((state) => state.prerequisiteDialogSkillId);
  const close = useSkillsUi((state) => state.openPrerequisiteDialog);
  return (
    <Dialog
      open={skillId !== null}
      onOpenChange={(open) => {
        if (!open) close(null);
      }}
      title={t('prerequisite_dialog.title')}
      showTitle
      className="w-[440px]"
    >
      {skillId ? (
        <PrerequisiteForm
          skillId={skillId}
          onClose={() => {
            close(null);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function PrerequisiteForm({
  skillId,
  onClose,
}: {
  skillId: string;
  onClose: () => void;
}): ReactElement | null {
  const { t } = useTranslation(['skills', 'common']);
  const snapshot = useSkillsSnapshot();
  const view = snapshot?.trees.find((candidate) =>
    candidate.skills.some((skill) => skill.id === skillId),
  );
  const target = view?.skills.find((skill) => skill.id === skillId);

  // Only skills that would not close a loop and are not prerequisites already.
  const candidates = useMemo<Skill[]>(() => {
    if (!view || !target) return [];
    const forbidden = descendantsOf(view.edges, skillId);
    const existing = new Set(
      view.edges.filter((edge) => edge.toSkillId === skillId).map((edge) => edge.fromSkillId),
    );
    return view.skills.filter(
      (skill) => skill.id !== skillId && !forbidden.has(skill.id) && !existing.has(skill.id),
    );
  }, [view, target, skillId]);

  const [fromId, setFromId] = useState('');
  const [level, setLevel] = useState('1');
  const [busy, setBusy] = useState(false);
  const chosen = candidates.find((skill) => skill.id === (fromId || candidates[0]?.id));

  if (!view || !target) return null;
  const parsed = Math.round(Number(level));
  const levelValid = Number.isFinite(parsed) && parsed >= 1 && parsed <= (chosen?.maxLevel ?? 1);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!chosen || !levelValid || busy) return;
    setBusy(true);
    const edge = await skillActions.addEdge(chosen.id, skillId, parsed);
    setBusy(false);
    if (edge) onClose();
  };

  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3.5"
    >
      <p className="text-[13px] text-text-muted">
        {t('skills:prerequisite_dialog.hint', { name: target.name })}
      </p>
      {candidates.length === 0 ? (
        <p className="rounded-md border border-border bg-bg-sunken px-3 py-2 text-[13px] text-text-muted">
          {t('skills:prerequisite_dialog.none')}
        </p>
      ) : (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-text-muted">
              {t('skills:prerequisite_dialog.skill')}
            </span>
            <NativeSelect
              value={chosen?.id ?? ''}
              onChange={(event) => {
                setFromId(event.target.value);
              }}
              className="w-full"
            >
              {candidates.map((skill) => (
                <option key={skill.id} value={skill.id}>
                  {skill.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-text-muted">
              {t('skills:prerequisite_dialog.level')}
            </span>
            <TextInput
              type="number"
              min={1}
              max={chosen?.maxLevel ?? 1}
              value={level}
              aria-invalid={!levelValid}
              onChange={(event) => {
                setLevel(event.target.value);
              }}
              className="tabular w-24 text-right"
            />
          </label>
        </>
      )}
      <div className="mt-1 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={!chosen || !levelValid || busy}>
          {t('skills:prerequisite_dialog.add')}
        </Button>
      </div>
    </form>
  );
}
