import type FullCalendar from '@fullcalendar/react';
import { ChevronLeft, ChevronRight, PanelRight, Repeat } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { sidePanelFits } from '@/domain/calendar/columns';
import { CALENDAR_VIEWS, dataRange, type CalendarView } from '@/domain/calendar/mapping';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useSetting, useSettingBinding } from '../../settings/hooks';
import { useToday } from '../../tasks/useToday';
import { useCalendarEvents } from '../hooks';
import { useCalendarUi } from '../store';
import { AgendaView } from './AgendaView';
import { CalendarGrid, type GridView } from './CalendarGrid';
import { CalendarQuickAdd } from './CalendarQuickAdd';
import { UnscheduledPanel } from './UnscheduledPanel';

const GRID_VIEW: Record<Exclude<CalendarView, 'agenda'>, GridView> = {
  week: 'timeGridWeek',
  day: 'timeGridDay',
  month: 'dayGridMonth',
};

interface VisibleRange {
  start: string;
  end: string;
  title: string;
}

/** A failed save already told the user (toast) and the log; nothing more to do here. */
function ignoreFailure(save: Promise<void>): void {
  save.catch(() => undefined);
}

/** Tracks an element's width (0 until measured, and in tests without a layout engine). */
function useWidth(): [(element: HTMLDivElement | null) => void, number] {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      setWidth((current) => (current === next ? current : next));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [element]);
  return [setElement, width];
}

/** The calendar: week, month, day (with the unscheduled list) and agenda (docs/features/calendar.md). */
export function CalendarPage(): ReactElement {
  const { t } = useTranslation('calendar');
  const today = useToday();
  const { value: view, set: setView } = useSettingBinding('calendar.view');
  const { value: showHabits, set: setShowHabits } = useSettingBinding('calendar.show_habits');
  const { value: columnWidth, set: setColumnWidth } = useSettingBinding('calendar.column_width');
  const { value: showUnscheduled, set: setShowUnscheduled } = useSettingBinding(
    'calendar.show_unscheduled',
  );
  const anchor = useCalendarUi((state) => state.anchor) ?? today;
  const setAnchor = useCalendarUi((state) => state.setAnchor);
  const calendarRef = useRef<FullCalendar | null>(null);
  const [range, setRange] = useState<VisibleRange | null>(null);
  const showWeekends = useSetting('calendar.show_weekends');
  const [rowRef, rowWidth] = useWidth();

  const events = useCalendarEvents(range ? dataRange(range.start, range.end) : null);

  const onDatesSet = useCallback(
    (next: VisibleRange): void => {
      setRange((current) =>
        current?.start === next.start && current.end === next.end && current.title === next.title
          ? current
          : next,
      );
      // Keep "where I am" when switching views: today if it is visible, else the first day.
      setAnchor(today >= next.start && today <= next.end ? today : next.start);
    },
    [setAnchor, today],
  );

  const api = (): ReturnType<FullCalendar['getApi']> | undefined => calendarRef.current?.getApi();
  const isGrid = view !== 'agenda';
  // The "No date" list steps aside on its own when keeping it would squeeze the days.
  const sideFits = sidePanelFits(rowWidth, view === 'day' ? 1 : showWeekends ? 7 : 5);
  const showSide = (view === 'week' || view === 'day') && showUnscheduled && sideFits;

  return (
    <div className="flex h-full flex-col">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[24px] text-text">{t('title')}</h1>
        {isGrid ? (
          <div className="flex items-center gap-1">
            <IconButton
              label={t('toolbar.prev')}
              icon={<ChevronLeft size={16} strokeWidth={1.75} />}
              onClick={() => {
                api()?.prev();
              }}
            />
            <IconButton
              label={t('toolbar.next')}
              icon={<ChevronRight size={16} strokeWidth={1.75} />}
              onClick={() => {
                api()?.next();
              }}
            />
            <Button
              size="sm"
              onClick={() => {
                api()?.today();
              }}
            >
              {t('toolbar.today')}
            </Button>
            <span className="ml-2 text-[15px] text-text" aria-live="polite">
              {range?.title}
            </span>
          </div>
        ) : (
          <span className="text-[15px] text-text-muted">{t('agenda.subtitle')}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {view === 'week' || view === 'day' ? (
            <IconButton
              label={t(sideFits ? 'toolbar.unscheduled' : 'toolbar.unscheduled_no_room')}
              variant={showSide ? 'active' : 'ghost'}
              aria-pressed={showSide}
              disabled={!sideFits}
              icon={<PanelRight size={15} strokeWidth={1.75} />}
              onClick={() => {
                ignoreFailure(setShowUnscheduled(!showUnscheduled));
              }}
            />
          ) : null}
          <Button
            size="sm"
            variant={showHabits ? 'primary' : 'secondary'}
            aria-pressed={showHabits}
            onClick={() => {
              ignoreFailure(setShowHabits(!showHabits));
            }}
          >
            <Repeat size={13} strokeWidth={1.75} aria-hidden="true" />
            {t('toolbar.habits')}
          </Button>
          <SegmentedControl
            aria-label={t('toolbar.view')}
            value={view}
            onValueChange={(next) => {
              ignoreFailure(setView(next));
            }}
            options={CALENDAR_VIEWS.map((value) => ({ value, label: t(`view.${value}`) }))}
          />
        </div>
      </header>

      {isGrid ? (
        <div ref={rowRef} className="flex min-h-[520px] min-w-0 flex-1 gap-4">
          <div className="min-w-0 flex-1">
            {/* Remounted per view so FullCalendar starts on the date we are looking at. */}
            <CalendarGrid
              key={view}
              calendarRef={calendarRef}
              view={GRID_VIEW[view]}
              initialDate={anchor}
              events={events}
              columnWidth={columnWidth}
              onColumnWidthChange={(width) => {
                ignoreFailure(setColumnWidth(width));
              }}
              onDatesSet={onDatesSet}
            />
          </div>
          {showSide ? <UnscheduledPanel day={view === 'day' ? anchor : null} /> : null}
        </div>
      ) : (
        <AgendaView />
      )}

      <CalendarQuickAdd />
    </div>
  );
}
