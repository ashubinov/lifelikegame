import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HOTKEY_ACTIONS,
  HOTKEY_GROUPS,
  effectiveBindings,
  hotkeyLabelKey,
} from '@/domain/hotkeyCatalog';
import { useSetting } from '@/features/settings/hooks';
import { Dialog } from '@/ui/Dialog';
import { HotkeyKeys } from '@/ui/HotkeyKeys';
import { Kbd } from '@/ui/Kbd';
import { useShellStore } from './shellStore';

/** The keyboard cheat sheet on `?`: every action and its current key, grouped. */
export function CheatSheet(): ReactElement {
  const { t } = useTranslation('settings');
  const open = useShellStore((state) => state.cheatSheetOpen);
  const setOpen = useShellStore((state) => state.setCheatSheetOpen);
  const overrides = useSetting('hotkeys.bindings');
  const bindings = useMemo(() => effectiveBindings(overrides), [overrides]);
  const translate = t as unknown as (key: string) => string;

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t('hotkeys.cheatsheet')}
      showTitle
      className="max-h-[82vh] w-[720px] overflow-y-auto"
    >
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {HOTKEY_GROUPS.map((group) => (
          <section key={group}>
            <h3 className="mb-1.5 text-[12px] tracking-wide text-text-faint uppercase">
              {translate(`hotkeys.groups.${group}`)}
            </h3>
            <ul className="space-y-1">
              {HOTKEY_ACTIONS.filter((action) => action.group === group).map((action) => {
                const combo = bindings.get(action.id) ?? '';
                if (!combo) return null;
                return (
                  <li
                    key={action.id}
                    className="flex items-center justify-between gap-3 text-[13px]"
                  >
                    <span className="text-text">
                      {translate(`hotkeys.actions.${hotkeyLabelKey(action.id)}`)}
                    </span>
                    <HotkeyKeys combo={combo} thenLabel={t('hotkeys.then')} />
                  </li>
                );
              })}
              {group === 'general' ? (
                <li className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="text-text">{t('hotkeys.fixed_escape')}</span>
                  <Kbd>Esc</Kbd>
                </li>
              ) : null}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-5 text-[12px] text-text-muted">{t('hotkeys.cheatsheet_hint')}</p>
    </Dialog>
  );
}
