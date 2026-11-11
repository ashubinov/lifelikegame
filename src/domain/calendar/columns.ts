/**
 * Resizing the day columns of the calendar by dragging the border between two day headers.
 *
 * All columns share one width (`calendar.column_width`): dragging the border after column `i`
 * moves it to the pointer, so the new width is `(pointerX − firstColumnLeft) / (i + 1)`.
 */

export const MIN_COLUMN_WIDTH = 90;
export const MAX_COLUMN_WIDTH = 800;

/** How close to a header's right edge (px) a press counts as grabbing the border. */
export const RESIZE_EDGE_PX = 6;

export function clampColumnWidth(width: number): number {
  return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
}

/** Is the pointer on the draggable border at `edgeX` (a header cell's right edge)? */
export function isOnResizeEdge(
  pointerX: number,
  edgeX: number,
  tolerance = RESIZE_EDGE_PX,
): boolean {
  return pointerX <= edgeX + 1 && pointerX >= edgeX - tolerance;
}

/** The column width that puts the border after column `index` (0-based) under the pointer. */
export function widthForBorder(pointerX: number, firstColumnLeft: number, index: number): number {
  return clampColumnWidth((pointerX - firstColumnLeft) / (index + 1));
}

/**
 * What to store when a drag ends: a width at or below what fits the window means "fit"
 * (stored as 0), so the grid keeps following the window instead of staying at a fixed size.
 */
export function committedWidth(width: number, fitWidth: number): number {
  return width <= Math.ceil(fitWidth) ? 0 : clampColumnWidth(width);
}

/** The narrowest a day column gets in week and month views before the grid scrolls sideways. */
export const MIN_DAY_WIDTH = 120;
/** Width of the time axis in the week and day views. */
export const TIME_AXIS_WIDTH = 64;
/** What the "No date" side list takes from the calendar row: its width plus the gap. */
export const SIDE_PANEL_SPACE = 256 + 16;

/**
 * Does the "No date" list fit beside the grid without pushing day columns below
 * `MIN_DAY_WIDTH`? A small window (or a high display scale plus the AI panel) hides it
 * automatically instead of leaving two squeezed days. An unmeasured row (0) counts as fitting.
 */
export function sidePanelFits(rowWidth: number, days: number): boolean {
  if (rowWidth <= 0) return true;
  return rowWidth - SIDE_PANEL_SPACE >= TIME_AXIS_WIDTH + days * MIN_DAY_WIDTH;
}
