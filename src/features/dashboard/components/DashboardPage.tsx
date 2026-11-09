import { LayoutGrid, Pencil, RotateCcw, Check } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import ReactGridLayout, { useContainerWidth, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { resolveLayout, widgetsOn } from '@/domain/dashboard/layout';
import {
  DASHBOARD_BREAKPOINTS,
  DASHBOARD_COLS,
  GRID_ROW_HEIGHT,
  WIDGET_SIZES,
  type DashboardBreakpoint,
} from '@/domain/dashboard/widgets';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import '@/ui/dashboard.css';
import { useSetting } from '../../settings/hooks';
import { removeDashboardWidget, resetDashboardLayout, saveLayout } from '../layoutActions';
import { useDashboardUi } from '../store';
import { WidgetDrawer } from './WidgetDrawer';
import { WidgetFrame } from './WidgetFrame';
import { WIDGETS } from './widgets/registry';

const MARGIN: readonly [number, number] = [16, 16];

/** The home screen: a widget grid that can be rearranged (docs/features/stats-and-dashboard.md). */
export function DashboardPage(): ReactElement {
  const { t } = useTranslation('dashboard');
  const saved = useSetting('dashboard.layout');
  const editing = useDashboardUi((state) => state.editing);
  const drawerOpen = useDashboardUi((state) => state.drawerOpen);
  const setEditing = useDashboardUi((state) => state.setEditing);
  const setDrawerOpen = useDashboardUi((state) => state.setDrawerOpen);
  const { width, containerRef, mounted } = useContainerWidth();

  const breakpoint: DashboardBreakpoint = width >= DASHBOARD_BREAKPOINTS.lg ? 'lg' : 'sm';
  const items = useMemo(() => resolveLayout(saved, breakpoint), [saved, breakpoint]);
  const layout = useMemo(
    () =>
      items.map((item) => ({
        ...item,
        minW: Math.min(WIDGET_SIZES[item.i].minW, DASHBOARD_COLS[breakpoint]),
        minH: WIDGET_SIZES[item.i].minH,
      })),
    [items, breakpoint],
  );
  const present = useMemo(() => widgetsOn(items), [items]);

  // Positions are stored when a drag or a resize ends, not on every re-compaction.
  const store = (next: Layout): void => {
    saveLayout(
      breakpoint,
      next.map(({ i, x, y, w, h }) => ({ i, x, y, w, h })),
    );
  };

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-[1400px]">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 id="page-title" className="mr-auto text-[24px] text-text">
          {t('title')}
        </h1>
        {editing ? (
          <>
            <Button
              size="sm"
              onClick={() => {
                setDrawerOpen(!drawerOpen);
              }}
            >
              <LayoutGrid size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('edit.widgets')}
            </Button>
            <Button size="sm" variant="ghost" onClick={resetDashboardLayout}>
              <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('edit.reset')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setEditing(false);
              }}
            >
              <Check size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('edit.done')}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
            {t('edit.start')}
          </Button>
        )}
      </header>

      <div className="flex items-start gap-4">
        <div ref={containerRef} className="min-w-0 flex-1">
          {mounted && items.length === 0 ? (
            <EmptyState
              title={t('empty.title')}
              hint={t('empty.hint')}
              action={
                <Button
                  onClick={() => {
                    setEditing(true);
                    setDrawerOpen(true);
                  }}
                >
                  {t('edit.widgets')}
                </Button>
              }
            />
          ) : null}
          {mounted && items.length > 0 ? (
            <ReactGridLayout
              className={editing ? 'dashboard-grid is-editing' : 'dashboard-grid'}
              width={width}
              layout={layout}
              gridConfig={{
                cols: DASHBOARD_COLS[breakpoint],
                rowHeight: GRID_ROW_HEIGHT,
                margin: MARGIN,
                containerPadding: [0, 0],
              }}
              dragConfig={{ enabled: editing, handle: '.widget-drag-handle' }}
              resizeConfig={{ enabled: editing }}
              onDragStop={store}
              onResizeStop={store}
            >
              {items.map((item) => {
                const Body = WIDGETS[item.i].Component;
                return (
                  <div key={item.i}>
                    <WidgetFrame
                      id={item.i}
                      editing={editing}
                      onRemove={() => {
                        removeDashboardWidget(breakpoint, item.i);
                      }}
                    >
                      <Body />
                    </WidgetFrame>
                  </div>
                );
              })}
            </ReactGridLayout>
          ) : null}
        </div>
        {editing && drawerOpen ? (
          <WidgetDrawer
            breakpoint={breakpoint}
            present={present}
            onClose={() => {
              setDrawerOpen(false);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}
