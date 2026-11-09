/**
 * Dashboard layout rules, independent of react-grid-layout: what a saved layout means, the
 * default one, and adding / removing widgets. A saved layout is `{ [breakpoint]: items }`; a
 * breakpoint that was never edited is derived from the other one.
 */
import {
  DASHBOARD_COLS,
  DEFAULT_WIDGETS,
  WIDGET_SIZES,
  isWidgetId,
  type DashboardBreakpoint,
  type WidgetId,
} from './widgets';

export interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the `dashboard.layout` setting holds: the items of each breakpoint that was edited. */
export type SavedLayout = Record<string, LayoutItem[]>;
type SavedLayoutInput = Readonly<Record<string, readonly LayoutItem[]>>;

export interface WidgetItem extends LayoutItem {
  i: WidgetId;
}

const BREAKPOINTS = Object.keys(DASHBOARD_COLS) as DashboardBreakpoint[];

/** The size a widget starts with on a breakpoint. */
function sizeOn(id: WidgetId, breakpoint: DashboardBreakpoint): { w: number; h: number } {
  const size = WIDGET_SIZES[id];
  return { w: Math.min(size.w, DASHBOARD_COLS[breakpoint]), h: size.h };
}

/** Widgets side by side in the given order, wrapping to a new row when a line is full. */
function pack(ids: readonly WidgetId[], breakpoint: DashboardBreakpoint): WidgetItem[] {
  const cols = DASHBOARD_COLS[breakpoint];
  const items: WidgetItem[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const id of ids) {
    const { w, h } = sizeOn(id, breakpoint);
    if (x + w > cols) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    items.push({ i: id, x, y, w, h });
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }
  return items;
}

/** The layout of a fresh installation: level + streak, tasks + habits, goals + upcoming, XP. */
export function defaultLayout(breakpoint: DashboardBreakpoint): WidgetItem[] {
  return pack(DEFAULT_WIDGETS, breakpoint);
}

/** Keeps known, unique widgets inside the grid and at least their minimum size. */
function sanitize(items: readonly LayoutItem[], breakpoint: DashboardBreakpoint): WidgetItem[] {
  const cols = DASHBOARD_COLS[breakpoint];
  const seen = new Set<WidgetId>();
  const result: WidgetItem[] = [];
  for (const item of items) {
    if (!isWidgetId(item.i) || seen.has(item.i)) continue;
    seen.add(item.i);
    const min = WIDGET_SIZES[item.i];
    const w = Math.min(cols, Math.max(Math.min(min.minW, cols), item.w));
    const h = Math.max(min.minH, item.h);
    result.push({
      i: item.i,
      x: Math.min(Math.max(0, item.x), cols - w),
      y: Math.max(0, item.y),
      w,
      h,
    });
  }
  return result;
}

/** Reading order of a layout: top to bottom, left to right. */
function readingOrder(items: readonly LayoutItem[]): WidgetId[] {
  return [...items]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((item) => item.i)
    .filter(isWidgetId);
}

/**
 * The layout to show on a breakpoint. A saved layout for it wins (even an empty one: the user
 * removed everything); otherwise the layout of another saved breakpoint is re-packed in reading
 * order; with nothing saved the default is used.
 */
export function resolveLayout(
  saved: SavedLayoutInput,
  breakpoint: DashboardBreakpoint,
): WidgetItem[] {
  const own = saved[breakpoint];
  if (own) return sanitize(own, breakpoint);
  for (const other of BREAKPOINTS) {
    const items = saved[other];
    if (other !== breakpoint && items) {
      return pack(readingOrder(sanitize(items, other)), breakpoint);
    }
  }
  return defaultLayout(breakpoint);
}

/** Widgets that are on the dashboard. */
export function widgetsOn(items: readonly LayoutItem[]): Set<WidgetId> {
  return new Set(items.map((item) => item.i).filter(isWidgetId));
}

function overlaps(a: LayoutItem, b: LayoutItem): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * A new widget goes into the first free spot, scanning rows from the top and columns from the
 * left (so a gap left by a removed widget is filled first), in its default size.
 */
export function addWidget(
  items: readonly LayoutItem[],
  id: WidgetId,
  breakpoint: DashboardBreakpoint,
): WidgetItem[] {
  const current = sanitize(items, breakpoint);
  if (current.some((item) => item.i === id)) return current;
  const { w, h } = sizeOn(id, breakpoint);
  const cols = DASHBOARD_COLS[breakpoint];
  const bottom = current.reduce((max, item) => Math.max(max, item.y + item.h), 0);
  for (let y = 0; y <= bottom; y += 1) {
    for (let x = 0; x + w <= cols; x += 1) {
      const candidate: WidgetItem = { i: id, x, y, w, h };
      if (!current.some((item) => overlaps(candidate, item))) return [...current, candidate];
    }
  }
  return [...current, { i: id, x: 0, y: bottom, w, h }];
}

export function removeWidget(items: readonly LayoutItem[], id: WidgetId): LayoutItem[] {
  return items.filter((item) => item.i !== id);
}

/**
 * Stores the layout of one breakpoint and leaves the others as they were. A breakpoint the user
 * never touched keeps following the edited one (it is derived again on the next read).
 */
export function withBreakpointLayout(
  saved: SavedLayoutInput,
  breakpoint: DashboardBreakpoint,
  items: readonly LayoutItem[],
): SavedLayout {
  const next: SavedLayout = {};
  for (const [key, value] of Object.entries(saved)) {
    if (key !== breakpoint) next[key] = [...value];
  }
  next[breakpoint] = sanitize(items, breakpoint).map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));
  return next;
}
