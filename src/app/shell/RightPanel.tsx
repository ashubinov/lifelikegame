import { X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { useTranslation } from 'react-i18next';
import { TaskDetail } from '@/features/tasks/components/TaskDetail';
import { useTasksUi } from '@/features/tasks/store';
import { setSetting } from '@/features/settings/actions';
import { useSetting } from '@/features/settings/hooks';
import { cn } from '@/lib/cn';
import { useViewportWidth } from '@/lib/useViewportWidth';
import { logger } from '@/services/logger';
import { EmptyState } from '@/ui/EmptyState';
import { IconButton } from '@/ui/IconButton';
import { ICON_STROKE } from './navItems';
import { useShellStore } from './shellStore';

const MIN_WIDTH = 280;
const MAX_WIDTH = 720;
const KEY_STEP = 16;
/** Below this window width the panel overlays the content instead of pushing it. */
export const RIGHT_PANEL_OVERLAY_WIDTH = 1200;

const clamp = (value: number, max: number): number => Math.min(Math.max(value, MIN_WIDTH), max);

/** The AI / details panel on the right (Ctrl+J). Its width is a persisted setting. */
export function RightPanel(): ReactElement | null {
  const { t } = useTranslation(['shell', 'tasks']);
  const open = useShellStore((state) => state.rightPanelOpen);
  const setOpen = useShellStore((state) => state.setRightPanelOpen);
  const savedWidth = useSetting('layout.right_panel_width');
  const detailId = useTasksUi((state) => state.detailId);
  const detailTick = useTasksUi((state) => state.detailTick);
  const openDetail = useTasksUi((state) => state.openDetail);
  const viewportWidth = useViewportWidth();

  // While dragging we keep the width locally and persist once, on release.
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragStart = useRef<{ x: number; width: number } | null>(null);

  // Asking for a task's details (Enter, the row button) shows the panel.
  useEffect(() => {
    if (detailTick > 0) setOpen(true);
  }, [detailTick, setOpen]);

  const overlay = viewportWidth < RIGHT_PANEL_OVERLAY_WIDTH;
  // Always leave room for the page: sidebar (≤220) plus a usable content column.
  const maxWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, viewportWidth - 480));
  const width = clamp(dragWidth ?? savedWidth, maxWidth);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && overlay && !event.defaultPrevented) setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, overlay, setOpen]);

  if (!open) return null;

  const persist = (next: number): void => {
    setSetting('layout.right_panel_width', Math.round(clamp(next, MAX_WIDTH))).catch(
      (error: unknown) => {
        logger.error('failed to save right panel width', error);
      },
    );
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { x: event.clientX, width };
    setDragWidth(width);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const start = dragStart.current;
    if (!start) return;
    // The panel is on the right: dragging left makes it wider.
    setDragWidth(clamp(start.width + (start.x - event.clientX), maxWidth));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (!dragStart.current) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    dragStart.current = null;
    if (dragWidth !== null) persist(dragWidth);
    setDragWidth(null);
  };
  const onResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    persist(clamp(width + (event.key === 'ArrowLeft' ? KEY_STEP : -KEY_STEP), maxWidth));
  };

  return (
    <aside
      aria-label={detailId ? t('tasks:detail.title') : t('shell:right_panel.title')}
      style={{ width }}
      className={cn(
        'relative flex shrink-0 flex-col border-l border-border bg-bg-elevated',
        overlay && 'absolute inset-y-0 right-0 z-30 shadow-lg',
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('shell:right_panel.resize')}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={maxWidth}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={onResizeKeyDown}
        className={cn(
          'absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none',
          'after:absolute after:inset-y-0 after:left-[3px] after:w-px after:bg-transparent after:transition-colors',
          'hover:after:bg-accent focus-visible:after:bg-accent',
          dragWidth !== null && 'after:bg-accent',
        )}
      />
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <h2 className="text-[13px] text-text">
          {detailId ? t('tasks:detail.title') : t('shell:right_panel.title')}
        </h2>
        <IconButton
          label={t('shell:right_panel.close')}
          shortcut="Ctrl J"
          onClick={() => {
            openDetail(null);
            setOpen(false);
          }}
          icon={<X size={15} strokeWidth={ICON_STROKE} />}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {detailId ? (
          <TaskDetail key={detailId} taskId={detailId} />
        ) : (
          <EmptyState
            title={t('shell:right_panel.empty_title')}
            hint={t('shell:right_panel.empty_hint')}
          />
        )}
      </div>
    </aside>
  );
}
