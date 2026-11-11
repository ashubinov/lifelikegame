import { RotateCcw } from 'lucide-react';
import { useId, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/ui/IconButton';
import { matchesSearch, useSettingsSearch } from './search';

interface SettingRowProps {
  label: string;
  description?: string;
  /** Show the "reset to default" button (only when the value differs from the default). */
  canReset?: boolean;
  onReset?: () => void;
  /** Controls that are wide (theme grid) stack under the label instead of sitting beside it. */
  stacked?: boolean;
  /** Extra words the settings search should find this row by. */
  keywords?: string;
  children: (labelId: string) => ReactNode;
}

/** A settings line: label + description on the left, the control on the right (settings.md). */
export function SettingRow({
  label,
  description,
  canReset,
  onReset,
  stacked,
  keywords,
  children,
}: SettingRowProps): ReactElement | null {
  const { t } = useTranslation('common');
  const labelId = useId();
  const search = useSettingsSearch();
  if (
    search.query &&
    !search.sectionMatched &&
    !matchesSearch(search.query, label, description, keywords)
  ) {
    return null;
  }
  return (
    <div
      data-setting-row=""
      className={
        stacked
          ? 'flex flex-col gap-3 border-b border-border py-4 last:border-b-0'
          : 'flex items-center justify-between gap-6 border-b border-border py-4 last:border-b-0'
      }
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span id={labelId} className="text-[14px] text-text">
            {label}
          </span>
          {canReset && onReset ? (
            <IconButton
              size="sm"
              label={t('reset_to_default')}
              onClick={onReset}
              icon={<RotateCcw size={12} strokeWidth={1.75} />}
            />
          ) : null}
        </div>
        {description ? (
          <p className="mt-0.5 max-w-xl text-[13px] text-text-muted">{description}</p>
        ) : null}
      </div>
      <div className={stacked ? undefined : 'shrink-0'}>{children(labelId)}</div>
    </div>
  );
}
