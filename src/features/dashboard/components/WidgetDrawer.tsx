import { Plus, X } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { WIDGET_IDS, type DashboardBreakpoint, type WidgetId } from '@/domain/dashboard/widgets';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { useAiConfigured } from '../../ai/hooks';
import { addDashboardWidget, removeDashboardWidget } from '../layoutActions';
import { WIDGETS } from './widgets/registry';

interface WidgetDrawerProps {
  breakpoint: DashboardBreakpoint;
  /** Widgets that are on the dashboard now. */
  present: ReadonlySet<WidgetId>;
  onClose: () => void;
}

/**
 * The widget library: every widget with a short description and an add / remove button. It sits
 * beside the grid instead of covering it, so the layout can be edited while it is open.
 */
export function WidgetDrawer({ breakpoint, present, onClose }: WidgetDrawerProps): ReactElement {
  const { t } = useTranslation('dashboard');
  // The tip widget needs the AI: it is not offered until a provider exists.
  const aiConfigured = useAiConfigured();
  return (
    <aside
      aria-label={t('drawer.title')}
      className="sticky top-0 flex max-h-[calc(100vh-10rem)] w-72 shrink-0 flex-col rounded-lg border border-border bg-bg-elevated"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <h2 className="text-[14px] font-medium text-text">{t('drawer.title')}</h2>
        <IconButton
          label={t('drawer.close')}
          icon={<X size={15} strokeWidth={1.75} />}
          onClick={onClose}
        />
      </header>
      <ul className="min-h-0 flex-1 divide-y divide-border overflow-auto">
        {WIDGET_IDS.filter(
          (id) => id !== 'ai_tip' || aiConfigured !== false || present.has(id),
        ).map((id) => {
          const Icon = WIDGETS[id].icon;
          const on = present.has(id);
          return (
            <li key={id} className="flex items-start gap-3 px-3 py-2.5">
              <Icon size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-text-faint" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] text-text">{t(`widgets.${id}.title`)}</div>
                <div className="text-[12px] text-text-faint">{t(`widgets.${id}.description`)}</div>
              </div>
              {on ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('drawer.remove', { title: t(`widgets.${id}.title`) })}
                  onClick={() => {
                    removeDashboardWidget(breakpoint, id);
                  }}
                >
                  {t('drawer.remove_short')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  aria-label={t('drawer.add', { title: t(`widgets.${id}.title`) })}
                  onClick={() => {
                    addDashboardWidget(breakpoint, id);
                  }}
                >
                  <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                  {t('drawer.add_short')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
