import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { resolveThemeTokens } from '@/domain/theme/resolve';
import { cn } from '@/lib/cn';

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
  const { t } = useTranslation('settings');
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const ids = BUILTIN_THEMES.map((theme) => theme.id);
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
      {BUILTIN_THEMES.map((theme, index) => {
        const tokens = resolveThemeTokens(theme);
        const selected = theme.id === selectedId;
        const name = t(`themes.${theme.id as 'graphite'}`);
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
            onClick={() => {
              onSelect(theme.id);
            }}
            className={cn(
              'group flex flex-col gap-2 rounded-lg border bg-bg-elevated p-2 text-left transition-colors duration-(--motion-fast)',
              selected
                ? 'border-accent ring-1 ring-accent'
                : 'border-border hover:border-border-strong',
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
            <span className="flex items-baseline justify-between gap-2 px-0.5">
              <span className="truncate text-[13px] text-text">{name}</span>
              <span className="shrink-0 text-[11px] text-text-faint">
                {t(`theme_mode.${theme.mode}`)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
