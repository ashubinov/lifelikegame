import { Download, MoreHorizontal } from 'lucide-react';
import { Suspense, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CsvTable } from '@/domain/stats/csv';
import type { DateRange } from '@/domain/stats/range';
import { cn } from '@/lib/cn';
import { ChartErrorBoundary } from '@/ui/charts/Chart';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { exportCsv } from '../exportCsv';

interface ChartCardProps {
  title: string;
  /** One line under the title: a total, a delta, what the axis means. */
  subtitle?: ReactNode;
  /** The data behind the chart; without it there is no export entry. */
  csv?: CsvTable;
  range: DateRange;
  /** Controls next to the menu (a segmented switch, a select). */
  controls?: ReactNode;
  /** Show the empty state instead of the chart. */
  empty?: boolean;
  emptyHint?: string;
  className?: string;
  children: ReactNode;
}

/** A titled card around one chart with the "⋮" menu (Export CSV), an empty state and a fallback. */
export function ChartCard({
  title,
  subtitle,
  csv,
  range,
  controls,
  empty = false,
  emptyHint,
  className,
  children,
}: ChartCardProps): ReactElement {
  const { t } = useTranslation('stats');
  return (
    <section
      aria-label={title}
      className={cn(
        'flex min-w-0 flex-col rounded-lg border border-border bg-bg-elevated p-4',
        className,
      )}
    >
      <header className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[14px] font-medium text-text">{title}</h2>
          {subtitle ? <div className="mt-0.5 text-[12px] text-text-muted">{subtitle}</div> : null}
        </div>
        {controls}
        {csv ? (
          <MenuRoot>
            <MenuTrigger asChild>
              <IconButton
                label={t('card.menu', { title })}
                icon={<MoreHorizontal size={16} strokeWidth={1.75} />}
              />
            </MenuTrigger>
            <MenuContent>
              <MenuItem
                icon={<Download size={14} strokeWidth={1.75} />}
                disabled={empty}
                onSelect={() => {
                  void exportCsv(csv, range);
                }}
              >
                {t('export.csv')}
              </MenuItem>
            </MenuContent>
          </MenuRoot>
        ) : null}
      </header>
      {empty ? (
        <EmptyState
          className="py-8"
          title={t('card.empty_title')}
          hint={emptyHint ?? t('card.empty_hint')}
        />
      ) : (
        <ChartErrorBoundary message={t('card.failed')}>
          <Suspense fallback={<div className="h-40 animate-pulse rounded-md bg-bg-sunken" />}>
            {children}
          </Suspense>
        </ChartErrorBoundary>
      )}
    </section>
  );
}
