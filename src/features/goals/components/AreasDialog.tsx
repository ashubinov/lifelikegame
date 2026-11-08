import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { GOAL_COLORS, MAX_AREA_NAME_LENGTH, type Area } from '@/domain/goals/types';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { IconButton } from '@/ui/IconButton';
import { NativeSelect, TextInput } from '@/ui/Input';
import { areaActions } from '../actions';
import { useAreas } from '../hooks';
import { GOAL_ICON_NAMES } from '../icons';
import { useGoalsUi } from '../store';
import { GoalIcon } from './GoalIcon';

/** Manage life areas: rename, recolour, change the icon, reorder, add, delete. */
export function AreasDialog(): ReactElement {
  const { t } = useTranslation('goals');
  const open = useGoalsUi((state) => state.areasOpen);
  const setOpen = useGoalsUi((state) => state.setAreasOpen);
  const areas = useAreas();
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);

  const items = areas.map((area) => ({ id: area.id, sortOrder: area.sortOrder }));

  const add = async (): Promise<void> => {
    const trimmed = name.trim();
    if (trimmed === '') return;
    const area = await areaActions.create({
      name: trimmed,
      color: GOAL_COLORS[areas.length % GOAL_COLORS.length] ?? null,
      icon: 'target',
    });
    if (area) setName('');
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t('areas.title')}
      description={t('areas.description')}
      showTitle
      className="w-[520px]"
    >
      <ul className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
        {areas.map((area, index) => (
          <li key={area.id} className="rounded-md border border-border bg-bg-elevated p-2">
            <AreaRow area={area} />
            <div className="mt-1.5 flex items-center justify-between">
              <div className="flex gap-0.5">
                <IconButton
                  size="sm"
                  label={t('areas.move_up')}
                  disabled={index === 0}
                  onClick={() => {
                    void areaActions.reorder(items, area.id, index - 1);
                  }}
                  icon={<ArrowUp size={13} strokeWidth={1.75} />}
                />
                <IconButton
                  size="sm"
                  label={t('areas.move_down')}
                  disabled={index === areas.length - 1}
                  onClick={() => {
                    void areaActions.reorder(items, area.id, index + 1);
                  }}
                  icon={<ArrowDown size={13} strokeWidth={1.75} />}
                />
              </div>
              {confirming === area.id ? (
                <span className="flex items-center gap-2 text-[12px] text-text-muted">
                  {t('areas.delete_hint')}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      setConfirming(null);
                      void areaActions.remove(area.id);
                    }}
                  >
                    {t('areas.delete_confirm')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setConfirming(null);
                    }}
                  >
                    {t('areas.keep')}
                  </Button>
                </span>
              ) : (
                <IconButton
                  size="sm"
                  variant="danger"
                  label={t('areas.delete')}
                  onClick={() => {
                    setConfirming(area.id);
                  }}
                  icon={<Trash2 size={13} strokeWidth={1.75} />}
                />
              )}
            </div>
          </li>
        ))}
        {areas.length === 0 ? (
          <li className="px-2 py-4 text-center text-[13px] text-text-muted">{t('areas.empty')}</li>
        ) : null}
      </ul>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <TextInput
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          aria-label={t('areas.new_name')}
          placeholder={t('areas.new_name')}
          maxLength={MAX_AREA_NAME_LENGTH}
          className="flex-1"
        />
        <Button type="submit" variant="secondary" disabled={name.trim() === ''}>
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('areas.add')}
        </Button>
      </form>
    </Dialog>
  );
}

/** Name, icon and colour of one area, saved as soon as each is changed. */
function AreaRow({ area }: { area: Area }): ReactElement {
  const { t } = useTranslation('goals');
  // Keyed by the stored name so an undo or outside change replaces the draft.
  return (
    <div className="flex items-center gap-2">
      <GoalIcon name={area.icon} color={area.color} />
      <AreaName key={area.name} area={area} />
      <NativeSelect
        aria-label={t('areas.icon')}
        value={area.icon ?? 'target'}
        onChange={(event) => {
          void areaActions.update(area.id, { icon: event.target.value });
        }}
        className="w-28"
      >
        {GOAL_ICON_NAMES.map((icon) => (
          <option key={icon} value={icon}>
            {icon}
          </option>
        ))}
      </NativeSelect>
      <div role="group" aria-label={t('areas.color')} className="flex gap-1">
        {GOAL_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={color}
            aria-pressed={area.color === color}
            onClick={() => {
              void areaActions.update(area.id, { color });
            }}
            className={cn(
              'size-4 rounded-full border border-transparent transition-shadow',
              area.color === color && 'ring-2 ring-text ring-offset-1 ring-offset-bg-elevated',
            )}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  );
}

function AreaName({ area }: { area: Area }): ReactElement {
  const { t } = useTranslation('goals');
  const [draft, setDraft] = useState(area.name);
  const commit = (): void => {
    const next = draft.trim();
    if (next !== '' && next !== area.name) void areaActions.update(area.id, { name: next });
    else setDraft(area.name);
  };
  return (
    <TextInput
      value={draft}
      aria-label={t('areas.name')}
      maxLength={MAX_AREA_NAME_LENGTH}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(area.name);
          event.currentTarget.blur();
        }
      }}
      className="min-w-0 flex-1"
    />
  );
}
