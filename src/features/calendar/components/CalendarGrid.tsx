import type {
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventDropArg,
  EventInput,
  EventMountArg,
} from '@fullcalendar/core';
import ruLocale from '@fullcalendar/core/locales/ru';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin, {
  type DateClickArg,
  type DropArg,
  type EventResizeDoneArg,
} from '@fullcalendar/interaction';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import { useNavigate } from '@tanstack/react-router';
import { Flag, Gem, Repeat, Target } from 'lucide-react';
import { useEffect, useMemo, type ReactElement, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import {
  dropToSchedule,
  resizedDuration,
  slotBounds,
  type CalendarEvent,
} from '@/domain/calendar/mapping';
import { Checkbox } from '@/ui/Checkbox';
import { cn } from '@/lib/cn';
import '@/ui/calendar.css';
import { useSetting } from '../../settings/hooks';
import { taskActions } from '../../tasks/actions';
import { useTasksUi } from '../../tasks/store';
import { localDate, localTime } from '../dateParts';
import { useCalendarUi } from '../store';
import { useColumnResize } from '../useColumnResize';

export type GridView = 'timeGridWeek' | 'timeGridDay' | 'dayGridMonth';

interface CalendarGridProps {
  calendarRef: RefObject<FullCalendar | null>;
  view: GridView;
  initialDate: string;
  events: readonly CalendarEvent[];
  /** Minimum width of one day column in px (0 = fit the window). */
  columnWidth: number;
  /** The user dragged a day border: the new minimum width (0 = fit the window). */
  onColumnWidthChange: (width: number) => void;
  onDatesSet: (arg: { start: string; end: string; title: string }) => void;
}

const FIRST_DAY = { monday: 1, sunday: 0, saturday: 6 } as const;
/** The narrowest a day column gets in week and month views before the grid scrolls sideways. */
export const MIN_DAY_WIDTH = 120;

/** FullCalendar wired to the app: drag, drop, resize and click all go through the task actions. */
export function CalendarGrid({
  calendarRef,
  view,
  initialDate,
  events,
  columnWidth,
  onColumnWidthChange,
  onDatesSet,
}: CalendarGridProps): ReactElement {
  const { i18n, t } = useTranslation('calendar');
  const navigate = useNavigate();
  const weekStart = useSetting('general.week_start');
  const dayStartHour = useSetting('general.day_start_hour');
  const startHour = useSetting('calendar.visible_start_hour');
  const endHour = useSetting('calendar.visible_end_hour');
  const slotMinutes = useSetting('calendar.slot_minutes');
  const showWeekends = useSetting('calendar.show_weekends');
  const defaultDuration = useSetting('calendar.default_duration_minutes');
  const timeStyle = useSetting('general.time_format');
  const openDetail = useTasksUi((state) => state.openDetail);
  const openQuickAdd = useCalendarUi((state) => state.openQuickAdd);

  const bounds = slotBounds(startHour, endHour);
  // Wider day columns make the grid scroll sideways instead of squeezing the events.
  const days = view === 'timeGridDay' ? 1 : showWeekends ? 7 : 5;
  const axis = view === 'dayGridMonth' ? 0 : 64;
  // Week and month have several day columns whose shared width can be dragged.
  const { ref: scrollRef, liveWidth } = useColumnResize({
    enabled: days > 1,
    onCommit: onColumnWidthChange,
  });
  const width = liveWidth ?? columnWidth;
  // "Fit the window" never squeezes a day below MIN_DAY_WIDTH: past that the grid scrolls sideways
  // (a narrow window, the AI panel and the unscheduled list together left ~45 px per day).
  const minWidth = days > 1 ? axis + days * Math.max(width, MIN_DAY_WIDTH) : undefined;
  useEffect(() => {
    calendarRef.current?.getApi().updateSize();
  }, [calendarRef, minWidth]);
  const hour12 = timeStyle === '12h';

  const inputs = useMemo<EventInput[]>(
    () =>
      events.map((event) => ({
        id: event.id,
        title: event.title,
        start: event.start,
        end: event.end ?? undefined,
        allDay: event.allDay,
        editable: event.editable,
        // Deadlines and the habit overlay sit above/below the tasks instead of among them.
        order: event.kind === 'deadline' ? -1 : event.kind === 'habit' ? 9 : 0,
        extendedProps: { ...event },
      })),
    [events],
  );

  const schedule = async (
    taskId: string,
    target: { allDay: boolean; date: Date },
    keepDuration: boolean,
  ): Promise<boolean> => {
    const place = dropToSchedule(
      {
        allDay: target.allDay,
        date: localDate(target.date),
        time: target.allDay ? null : localTime(target.date),
      },
      dayStartHour,
    );
    const task = await taskActions.update(taskId, {
      scheduledDate: place.scheduledDate,
      scheduledTime: place.scheduledTime,
      ...(place.scheduledTime !== null && !keepDuration
        ? { durationMinutes: defaultDuration }
        : {}),
    });
    return task !== undefined;
  };

  const onEventDrop = (info: EventDropArg): void => {
    const { taskId, kind } = info.event.extendedProps as CalendarEvent;
    if (kind !== 'task' || taskId === null || info.event.start === null) {
      info.revert();
      return;
    }
    const hadDuration = !info.oldEvent.allDay;
    void schedule(taskId, { allDay: info.event.allDay, date: info.event.start }, hadDuration).then(
      (ok) => {
        if (!ok) info.revert();
      },
    );
  };

  const onEventResize = (info: EventResizeDoneArg): void => {
    const { taskId } = info.event.extendedProps as CalendarEvent;
    const { start, end } = info.event;
    if (taskId === null || start === null || end === null) {
      info.revert();
      return;
    }
    const minutes = resizedDuration(
      { date: localDate(start), time: localTime(start) },
      { date: localDate(end), time: localTime(end) },
    );
    void taskActions.update(taskId, { durationMinutes: minutes }).then((task) => {
      if (!task) info.revert();
    });
  };

  const onExternalDrop = (info: DropArg): void => {
    const taskId = info.draggedEl.dataset.taskId;
    if (!taskId) return;
    void schedule(taskId, { allDay: info.allDay, date: info.date }, false);
  };

  const onDateClick = (info: DateClickArg): void => {
    const place = dropToSchedule(
      {
        allDay: info.allDay,
        date: localDate(info.date),
        time: info.allDay ? null : localTime(info.date),
      },
      dayStartHour,
    );
    openQuickAdd({ date: place.scheduledDate, time: place.scheduledTime });
  };

  const onEventClick = (info: EventClickArg): void => {
    const event = info.event.extendedProps as CalendarEvent;
    info.jsEvent.preventDefault();
    if ((event.kind === 'task' || event.kind === 'deadline') && event.taskId) {
      openDetail(event.taskId);
    } else if ((event.kind === 'goal' || event.kind === 'milestone') && event.goalId) {
      void navigate({ to: '/goals/$goalId', params: { goalId: event.goalId } });
    } else if (event.kind === 'habit' && event.habitId) {
      void navigate({ to: '/habits/$habitId', params: { habitId: event.habitId } });
    }
  };

  const onEventMount = (info: EventMountArg): void => {
    const { color } = info.event.extendedProps as CalendarEvent;
    if (color) info.el.style.setProperty('--ev', color);
    // The time axis already says when; the full time range stays available on hover.
    info.el.title = `${info.timeText} ${info.event.title}`.trim();
  };

  return (
    <div
      ref={scrollRef}
      className={cn(
        'lg-calendar h-full min-h-[520px] overflow-x-auto',
        liveWidth !== null && 'lg-calendar--resizing',
      )}
    >
      <div className="h-full" style={{ minWidth }}>
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView={view}
          initialDate={initialDate}
          locales={[ruLocale]}
          locale={i18n.language}
          firstDay={FIRST_DAY[weekStart]}
          headerToolbar={false}
          height="100%"
          events={inputs}
          editable
          droppable
          selectable={false}
          weekends={showWeekends}
          nowIndicator
          allDaySlot
          slotMinTime={bounds.min}
          slotMaxTime={bounds.max}
          slotDuration={{ minutes: slotMinutes }}
          snapDuration={{ minutes: 5 }}
          slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12 }}
          eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12 }}
          dayHeaderFormat={
            view === 'dayGridMonth' ? { weekday: 'short' } : { weekday: 'short', day: 'numeric' }
          }
          // Month cells stay tidy with "+N"; the week and day grids show every event.
          dayMaxEvents={view === 'dayGridMonth' ? 3 : false}
          expandRows
          eventClassNames={(arg) => {
            const event = arg.event.extendedProps as CalendarEvent;
            return ['cal-event', `cal-event--${event.kind}`, event.done ? 'cal-event--done' : ''];
          }}
          eventDidMount={onEventMount}
          dayHeaderDidMount={(info) => {
            if (days > 1) info.el.title = t('resize_hint');
          }}
          eventContent={(arg) => <EventBody arg={arg} />}
          eventClick={onEventClick}
          eventDrop={onEventDrop}
          eventResize={onEventResize}
          dateClick={onDateClick}
          drop={onExternalDrop}
          datesSet={(arg: DatesSetArg) => {
            onDatesSet({
              start: localDate(arg.start),
              // `end` is exclusive.
              end: localDate(new Date(arg.end.getTime() - 86_400_000)),
              title: arg.view.title,
            });
          }}
        />
      </div>
    </div>
  );
}

/** What an event shows inside: a tick for tasks, small icons for the read-only kinds. */
function EventBody({ arg }: { arg: EventContentArg }): ReactElement {
  const { t } = useTranslation('calendar');
  const event = arg.event.extendedProps as CalendarEvent;

  const icon =
    event.kind === 'deadline' ? (
      <Flag size={11} strokeWidth={2} aria-hidden="true" className="shrink-0" />
    ) : event.kind === 'milestone' ? (
      <Gem size={11} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
    ) : event.kind === 'goal' ? (
      <Target size={11} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
    ) : event.kind === 'habit' ? (
      <Repeat size={11} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
    ) : null;

  return (
    <div className="flex min-w-0 items-start gap-1 leading-tight">
      {event.kind === 'task' && event.taskId ? (
        <Checkbox
          size="sm"
          className="mt-px"
          checked={event.done}
          label={t(event.done ? 'event.reopen' : 'event.complete', { title: event.title })}
          onCheckedChange={() => {
            if (event.taskId) void taskActions.toggle(event.taskId);
          }}
        />
      ) : (
        icon
      )}
      <span className="min-w-0">
        <span className="cal-event__title break-words">{event.title}</span>
      </span>
    </div>
  );
}
