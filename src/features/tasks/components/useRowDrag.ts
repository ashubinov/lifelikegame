import { useCallback, useRef, useState, type PointerEvent, type RefObject } from 'react';

interface DragState {
  id: string;
  startY: number;
  offsetY: number;
  /** Final index of the dragged row among the list once dropped. */
  targetIndex: number;
  /** The row the dragged one would be inserted before (`null` = at the end). */
  dropBeforeId: string | null;
}

/**
 * Pointer-based vertical drag-and-drop for the top-level rows of a list. HTML5 drag-and-drop is
 * avoided on purpose (WebView2 intercepts it for file drops); pointer capture on the grip keeps
 * move/up events flowing even when the pointer leaves the handle.
 */
export function useRowDrag(
  container: RefObject<HTMLElement | null>,
  onDrop: (id: string, targetIndex: number) => void,
) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const update = useCallback((next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  }, []);

  const locate = useCallback(
    (clientY: number, draggedId: string): Pick<DragState, 'targetIndex' | 'dropBeforeId'> => {
      const rows = [
        ...(container.current?.querySelectorAll<HTMLElement>('[data-sortable-row]') ?? []),
      ];
      const others = rows.filter((row) => row.dataset.taskId !== draggedId);
      const above = others.filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.top + rect.height / 2 < clientY;
      }).length;
      return { targetIndex: above, dropBeforeId: others[above]?.dataset.taskId ?? null };
    },
    [container],
  );

  const onGripPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>, id: string) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      update({ id, startY: event.clientY, offsetY: 0, ...locate(event.clientY, id) });
    },
    [locate, update],
  );

  const onGripPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const current = dragRef.current;
      if (!current) return;
      update({
        ...current,
        offsetY: event.clientY - current.startY,
        ...locate(event.clientY, current.id),
      });
    },
    [locate, update],
  );

  const onGripPointerEnd = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const current = dragRef.current;
      if (!current) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      update(null);
      // A tiny movement is a click on the grip, not a reorder.
      if (Math.abs(current.offsetY) > 4 && event.type !== 'pointercancel') {
        onDrop(current.id, current.targetIndex);
      }
    },
    [onDrop, update],
  );

  return { drag, onGripPointerDown, onGripPointerMove, onGripPointerEnd };
}
