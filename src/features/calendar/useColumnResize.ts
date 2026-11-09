import { useEffect, useRef, useState, type RefObject } from 'react';
import { committedWidth, isOnResizeEdge, widthForBorder } from '@/domain/calendar/columns';

const HEADER_CELL = '.fc-col-header-cell';

/** Keeps the drag flowing when the pointer leaves the header (a no-op where capture is missing). */
function capture(element: HTMLElement, pointerId: number, on: boolean): void {
  try {
    if (on) element.setPointerCapture(pointerId);
    else if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
  } catch {
    // Not supported (jsdom) or the pointer is already gone: dragging still works without it.
  }
}

interface Options {
  /** Dragging is only offered where several day columns exist (week and month). */
  enabled: boolean;
  /** Called once when a drag ends (the new minimum width, 0 = fit the window) and on double click. */
  onCommit: (width: number) => void;
}

export interface ColumnResize {
  /** Put on the element that contains the calendar (the sideways scroll container). */
  ref: RefObject<HTMLDivElement | null>;
  /** The width while a drag is in progress, `null` otherwise. */
  liveWidth: number | null;
}

/**
 * Lets the user drag the border between two day headers to change the width of every day column
 * (the grid scrolls sideways once the columns no longer fit). A double click on a border returns
 * to "fit the window". The hit test works on FullCalendar's header cells, so no extra markup is
 * needed inside the calendar.
 */
export function useColumnResize({ enabled, onCommit }: Options): ColumnResize {
  const ref = useRef<HTMLDivElement>(null);
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  });

  useEffect(() => {
    const container = ref.current;
    if (!container || !enabled) return undefined;

    let drag: { index: number; firstLeft: number; fit: number; pointerId: number } | null = null;
    let latest = 0;

    const cellAt = (target: EventTarget | null): HTMLElement | null =>
      target instanceof Element ? target.closest<HTMLElement>(HEADER_CELL) : null;

    const borderCell = (event: PointerEvent | MouseEvent): HTMLElement | null => {
      const cell = cellAt(event.target);
      if (!cell) return null;
      return isOnResizeEdge(event.clientX, cell.getBoundingClientRect().right) ? cell : null;
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (drag) {
        latest = widthForBorder(event.clientX, drag.firstLeft, drag.index);
        setLiveWidth(latest);
        return;
      }
      container.style.cursor = borderCell(event) ? 'col-resize' : '';
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      const cell = borderCell(event);
      if (!cell) return;
      const cells = [...container.querySelectorAll<HTMLElement>(HEADER_CELL)];
      const first = cells[0];
      const index = cells.indexOf(cell);
      if (!first || index < 0) return;

      // Take the press away from FullCalendar (and from text selection).
      event.preventDefault();
      event.stopPropagation();
      const firstLeft = first.getBoundingClientRect().left;
      // What one column would measure if the grid just filled the window (the axis stays fixed).
      const axis = firstLeft - container.getBoundingClientRect().left + container.scrollLeft;
      const fit = (container.clientWidth - axis) / cells.length;
      drag = { index, firstLeft, fit, pointerId: event.pointerId };
      latest = widthForBorder(event.clientX, firstLeft, index);
      capture(container, event.pointerId, true);
      container.style.cursor = 'col-resize';
      setLiveWidth(latest);
    };

    const finish = (event: PointerEvent, apply: boolean): void => {
      if (drag?.pointerId !== event.pointerId) return;
      const { fit } = drag;
      drag = null;
      capture(container, event.pointerId, false);
      container.style.cursor = '';
      setLiveWidth(null);
      if (apply) commit.current(committedWidth(latest, fit));
    };
    const onPointerUp = (event: PointerEvent): void => {
      finish(event, true);
    };
    const onPointerCancel = (event: PointerEvent): void => {
      finish(event, false);
    };

    const onDoubleClick = (event: MouseEvent): void => {
      if (borderCell(event)) commit.current(0);
    };

    container.addEventListener('pointerdown', onPointerDown, true);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', onPointerUp);
    container.addEventListener('pointercancel', onPointerCancel);
    container.addEventListener('dblclick', onDoubleClick);
    return () => {
      container.removeEventListener('pointerdown', onPointerDown, true);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('pointercancel', onPointerCancel);
      container.removeEventListener('dblclick', onDoubleClick);
      container.style.cursor = '';
    };
  }, [enabled]);

  return { ref, liveWidth };
}
