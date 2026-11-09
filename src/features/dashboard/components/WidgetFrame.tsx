import { GripVertical, Settings2, X } from 'lucide-react';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WidgetId } from '@/domain/dashboard/widgets';
import { cn } from '@/lib/cn';
import { IconButton } from '@/ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/Popover';
import { WIDGETS } from './widgets/registry';

interface WidgetFrameProps {
  id: WidgetId;
  editing: boolean;
  onRemove: () => void;
  children: ReactNode;
}

/**
 * The card around every widget: title, the small settings popover (when the widget has options)
 * and, while editing the layout, a drag handle and a remove button.
 */
export function WidgetFrame({ id, editing, onRemove, children }: WidgetFrameProps): ReactElement {
  const { t } = useTranslation('dashboard');
  const definition = WIDGETS[id];
  const Icon = definition.icon;
  const Settings: ComponentType | undefined = definition.Settings;
  const title = t(`widgets.${id}.title`);

  return (
    <section
      aria-label={title}
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-lg border bg-bg-elevated',
        editing ? 'border-dashed border-border-strong' : 'border-border',
      )}
    >
      <header
        className={cn(
          'flex h-9 shrink-0 items-center gap-2 px-3',
          editing && 'widget-drag-handle cursor-grab active:cursor-grabbing',
        )}
      >
        {editing ? (
          <GripVertical
            size={14}
            strokeWidth={1.75}
            className="text-text-faint"
            aria-hidden="true"
          />
        ) : (
          <Icon size={14} strokeWidth={1.75} className="text-text-faint" aria-hidden="true" />
        )}
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-medium text-text-muted">{title}</h2>
        {Settings ? (
          <Popover>
            <PopoverTrigger asChild>
              <IconButton
                size="sm"
                label={t('frame.settings', { title })}
                icon={<Settings2 size={14} strokeWidth={1.75} />}
                // Dragging starts on the header; the button must stay clickable.
                onMouseDown={(event) => {
                  event.stopPropagation();
                }}
              />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
              <div className="mb-2 text-[13px] font-medium text-text">
                {t('frame.settings_title')}
              </div>
              <Settings />
            </PopoverContent>
          </Popover>
        ) : null}
        {editing ? (
          <IconButton
            size="sm"
            variant="danger"
            label={t('frame.remove', { title })}
            icon={<X size={14} strokeWidth={1.75} />}
            onMouseDown={(event) => {
              event.stopPropagation();
            }}
            onClick={onRemove}
          />
        ) : null}
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-3">{children}</div>
    </section>
  );
}
