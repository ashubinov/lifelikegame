import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { isBuiltinThemeId } from '@/domain/theme/userThemes';
import { useAllThemes } from '@/features/themes/store';
import { resolveThemeTokens } from '@/domain/theme/resolve';
import { cn } from '@/lib/cn';
import { Lock } from 'lucide-react';
import { useCosmeticState, useCosmetics } from '../../profile/hooks';

interface ThemePickerProps {
  selectedId: string;
  onSelect: (themeId: string) => void;
  'aria-labelledby': string;
}

/**
 * Live preview cards for every built-in theme, as an accessible radio group
 * (arrow keys move and select; only the selected card is in the tab order).
 */
export function ThemePicker({
  selectedId,
  onSelect,
  'aria-labelledby': labelledBy,
}: ThemePickerProps): ReactElement {
  const { t } = useTranslation(['settings', 'profile']);
  const cosmetics = useCosmetics();
  const stateOf = useCosmeticState();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const themes = useAllThemes();
  // A theme is selectable unless its cosmetic is still locked; the one already in use stays
  // selected even if it is locked (it was chosen before levels gated themes).
  const lockedBy = (themeId: string): number | null => {
    const cosmetic = cosmetics.find((item) => item.id === `theme.${themeId}`);
    if (!cosmetic || stateOf(cosmetic).unlocked) return null;
    return cosmetic.unlock.type === 'level' ? cosmetic.unlock.gte : 0;
  };
  const ids = themes
    .filter((theme) => theme.id === selectedId || lockedBy(theme.id) === null)
    .map((theme) => theme.id);
  const hasSelection = ids.includes(selectedId);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const current = Math.max(0, ids.indexOf(selectedId));
    const nextId = ids[(current + step + ids.length) % ids.length];
    if (!nextId) return;
    onSelect(nextId);
    buttons.current.get(nextId)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
      className="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      {themes.map((theme, index) => {
        const tokens = resolveThemeTokens(theme);
        const selected = theme.id === selectedId;
        const name = isBuiltinThemeId(theme.id)
          ? t(`settings:themes.${theme.id as 'graphite'}`)
          : theme.name;
        const lockLevel = selected ? null : lockedBy(theme.id);
        const locked = lockLevel !== null;
        return (
          <button
            key={theme.id}
            ref={(node) => {
              if (node) buttons.current.set(theme.id, node);
              else buttons.current.delete(theme.id);
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!hasSelection && index === 0) ? 0 : -1}
            disabled={locked}
            title={locked ? t('profile:cosmetics.unlock_level', { level: lockLevel }) : undefined}
            onClick={() => {
              onSelect(theme.id);
            }}
            className={cn(
              'group flex min-w-0 flex-col gap-2 rounded-lg border bg-bg-elevated p-2 text-left transition-colors duration-(--motion-fast)',
              selected
                ? 'border-accent ring-1 ring-accent'
                : 'border-border hover:border-border-strong',
              locked && 'cursor-not-allowed opacity-50 hover:border-border',
            )}
          >
            <span
              aria-hidden="true"
              style={{ background: tokens.bg, borderColor: tokens.border }}
              className="block rounded-md border p-2"
            >
              <span
                style={{ background: tokens['bg-elevated'], borderColor: tokens.border }}
                className="block rounded-sm border p-2"
              >
                <span
                  style={{ background: tokens.accent }}
                  className="block h-1.5 w-8 rounded-full"
                />
                <span
                  style={{ background: tokens['text-muted'] }}
                  className="mt-1.5 block h-1 w-full rounded-full opacity-60"
                />
                <span
                  style={{ background: tokens['text-muted'] }}
                  className="mt-1 block h-1 w-2/3 rounded-full opacity-40"
                />
              </span>
            </span>
            {/* Name on its own line, the mode / unlock condition under it: a long condition
                ("Откроется на 12 уровне") wraps inside the card instead of pushing out of it. */}
            <span className="flex min-w-0 flex-col gap-0.5 px-0.5">
              <span className="truncate text-[13px] text-text">{name}</span>
              <span className="flex min-w-0 items-start gap-1 text-[11px] leading-tight text-text-faint">
                {locked ? (
                  <Lock
                    size={11}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="mt-px shrink-0"
                  />
                ) : null}
                <span className="min-w-0 break-words">
                  {locked
                    ? t('profile:cosmetics.unlock_level', { level: lockLevel })
                    : t(`settings:theme_mode.${theme.mode}`)}
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
