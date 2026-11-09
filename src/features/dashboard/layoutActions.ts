/**
 * Changes to the saved dashboard layout. The layout lives in `dashboard.layout` as one entry per
 * breakpoint; every action edits only the breakpoint that is on screen (docs/03-design-system.md §9).
 */
import {
  addWidget,
  removeWidget,
  resolveLayout,
  withBreakpointLayout,
  type LayoutItem,
} from '@/domain/dashboard/layout';
import type { DashboardBreakpoint, WidgetId } from '@/domain/dashboard/widgets';
import { resetSetting, setSetting } from '../settings/actions';
import { reportFailure } from '../settings/components/reportFailure';
import { useSettingsStore } from '../settings/store';

function saved(): Record<string, readonly LayoutItem[]> {
  return useSettingsStore.getState().settings['dashboard.layout'];
}

/** Stores the positions after a drag or a resize. */
export function saveLayout(breakpoint: DashboardBreakpoint, items: readonly LayoutItem[]): void {
  setSetting('dashboard.layout', withBreakpointLayout(saved(), breakpoint, items)).catch(
    reportFailure('dashboard.layout'),
  );
}

export function addDashboardWidget(breakpoint: DashboardBreakpoint, id: WidgetId): void {
  const current = resolveLayout(saved(), breakpoint);
  setSetting(
    'dashboard.layout',
    withBreakpointLayout(saved(), breakpoint, addWidget(current, id, breakpoint)),
  ).catch(reportFailure('dashboard.layout'));
}

export function removeDashboardWidget(breakpoint: DashboardBreakpoint, id: WidgetId): void {
  const current = resolveLayout(saved(), breakpoint);
  setSetting(
    'dashboard.layout',
    withBreakpointLayout(saved(), breakpoint, removeWidget(current, id)),
  ).catch(reportFailure('dashboard.layout'));
}

/** Back to the default arrangement (both breakpoints); widget options are kept. */
export function resetDashboardLayout(): void {
  resetSetting('dashboard.layout').catch(reportFailure('dashboard.layout'));
}
