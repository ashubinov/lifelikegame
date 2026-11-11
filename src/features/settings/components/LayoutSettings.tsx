import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useMemo, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  moveSidebarItem,
  resolveSidebarItems,
  type NavItemId,
  type SidebarItem,
} from '@/domain/nav';
import { ICON_STROKE, NAV_ICONS } from '@/app/shell/navItems';
import { cn } from '@/lib/cn';
import { useRowDrag } from '@/lib/useRowDrag';
import { IconButton } from '@/ui/IconButton';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { NumberSetting, SwitchSetting } from './controls';
import { reportFailure } from './reportFailure';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

/** The order and visibility of the sidebar items (drag the grip, or use the arrow buttons). */
function SidebarItemsEditor({ labelId }: { labelId: string }): ReactElement {
  const { t } = useTranslation(['settings', 'nav']);
  const binding = useSettingBinding('layout.sidebar_items');
  const items = useMemo(() => resolveSidebarItems(binding.value), [binding.value]);
  const list = useRef<HTMLUListElement>(null);

  const save = (next: SidebarItem[]): void => {
    binding.set(next).catch(reportFailure('layout.sidebar_items'));
  };
  const { drag, onGripPointerDown, onGripPointerMove, onGripPointerEnd } = useRowDrag(
    list,
    (id, targetIndex) => {
      save(moveSidebarItem(items, id as NavItemId, targetIndex));
    },
  );

  return (
    <ul ref={list} aria-labelledby={labelId} className="flex flex-col gap-0.5">
      {items.map((item, index) => {
        const Icon = NAV_ICONS[item.id];
        const label = t(`nav:${item.id}`);
        const dragging = drag?.id === item.id;
        // Settings stays reachable: it can be moved but not hidden.
        const locked = item.id === 'settings';
        return (
          <li
            key={item.id}
            data-sortable-row=""
            data-sort-id={item.id}
            style={dragging ? { transform: `translateY(${String(drag.offsetY)}px)` } : undefined}
            className={cn(
              'flex h-9 items-center gap-2 rounded-md px-1.5 text-[13px]',
              dragging ? 'relative z-10 bg-bg-active shadow-md' : 'hover:bg-bg-hover',
              !item.visible && 'text-text-faint',
            )}
          >
            <span
              role="presentation"
              onPointerDown={(event) => {
                onGripPointerDown(event, item.id);
              }}
              onPointerMove={onGripPointerMove}
              onPointerUp={onGripPointerEnd}
              onPointerCancel={onGripPointerEnd}
              className="cursor-grab touch-none text-text-faint active:cursor-grabbing"
            >
              <GripVertical size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </span>
            <Icon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-text">{label}</span>
            <IconButton
              size="sm"
              label={t('settings:layout.move_up', { name: label })}
              disabled={index === 0}
              icon={<ArrowUp size={12} strokeWidth={1.75} />}
              onClick={() => {
                save(moveSidebarItem(items, item.id, index - 1));
              }}
            />
            <IconButton
              size="sm"
              label={t('settings:layout.move_down', { name: label })}
              disabled={index === items.length - 1}
              icon={<ArrowDown size={12} strokeWidth={1.75} />}
              onClick={() => {
                save(moveSidebarItem(items, item.id, index + 1));
              }}
            />
            <Switch
              aria-label={t('settings:layout.show_item', { name: label })}
              checked={item.visible}
              disabled={locked}
              onCheckedChange={(visible) => {
                save(items.map((entry) => (entry.id === item.id ? { ...entry, visible } : entry)));
              }}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Settings → Меню и панели (docs/03-design-system.md §5, §9 "sidebar"). */
export function LayoutSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const items = useSettingBinding('layout.sidebar_items');
  return (
    <Section title={t('sections.layout')}>
      <SettingRow
        stacked
        label={t('layout.sidebar_items.label')}
        description={t('layout.sidebar_items.description')}
        keywords="sidebar меню навигация пункты порядок скрыть"
        canReset={!items.isDefault}
        onReset={() => {
          items.reset().catch(reportFailure('layout.sidebar_items'));
        }}
      >
        {(labelId) => <SidebarItemsEditor labelId={labelId} />}
      </SettingRow>
      <SwitchSetting
        setting="layout.sidebar_collapsed"
        label={t('layout.sidebar_collapsed.label')}
        description={t('layout.sidebar_collapsed.description')}
      />
      <SwitchSetting
        setting="layout.sidebar_counters"
        label={t('layout.sidebar_counters.label')}
        description={t('layout.sidebar_counters.description')}
      />
      <NumberSetting
        setting="layout.right_panel_width"
        label={t('layout.right_panel_width.label')}
        description={t('layout.right_panel_width.description')}
        min={280}
        max={720}
        step={10}
        suffix="px"
      />
    </Section>
  );
}
