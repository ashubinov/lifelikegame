# Feature — Calendar

## Views
- **Week** (default): a FullCalendar timeGrid with an all-day row. The all-day row holds tasks with a `scheduled_date` but no time, plus milestones and goal deadlines. The time grid holds tasks with `scheduled_time` + `duration_minutes`, and focus sessions (read-only, faint).
- **Month**: dayGrid with dots/chips per day (max 3 visible, then "+N").
- **Day**: a single-day time grid next to the unscheduled list (the today backlog) for time-blocking.
- **Agenda**: a list of the next 30 days.

## Interactions
- Drag a task to another day or time → updates `scheduled_date` / `scheduled_time`. Resize → updates `duration_minutes`.
- Drag from the side panel "Unscheduled" (inbox + goal tasks without a date) onto the calendar → schedules it.
- Click an empty slot → quick-add popover pre-filled with the date/time.
- Click an event → opens the task detail sheet.
- Completed tasks show strikethrough and dimmed, with a checkbox on the event.
- Deadlines (`due_date`) appear as a thin red flag marker on that day, separate from scheduling.
- Habit occurrences can be shown as a toggleable overlay layer (off by default, to keep the view clean).

## Styling
Override FullCalendar's CSS entirely with design tokens (`src/ui/calendar.css`). Events take the goal color with a soft background (`color-mix` 18%) and a solid 3 px left border. Now-line uses the accent color.

## Settings
Week start, visible hours (e.g. 07:00–24:00), slot duration (15/30/60), show weekends, show completed, default event duration.

## Acceptance criteria
- [ ] Drag/drop and resize persist and survive reload.
- [ ] Logical-day boundary respected: a task at 01:00 belongs to the previous logical day in all lists, while the calendar displays real clock time.
- [ ] Looks native to the theme in both dark and light modes.

## Implementation notes (M3)

- **Engine.** FullCalendar **v6** (`core`, `daygrid`, `timegrid`, `interaction`, `react`) with its own toolbar (prev / next / today, view switch) and its CSS fully replaced by tokens in `src/ui/calendar.css`. The agenda is a plain list built from the same task components as «Предстоящие» (today + the next 30 days).
- **Logical vs real time.** Tasks store *logical* dates; the grid shows *real* clock time (`src/domain/calendar/mapping.ts`). With a 04:00 day start, a task at 01:00 on logical day D is drawn at 01:00 on D+1, and dropping something at 01:00 stores logical day D. Dropping on the all-day row clears the time.
- **What is drawn.** Tasks (goal colour: 18 % fill + 3 px left border; a checkbox on the event; finished ones dimmed and struck through), deadlines as thin red flags, milestone and goal deadlines as quiet all-day markers (click → the goal), and — switched on by the «Привычки» button, off by default — habit days as a dashed overlay (click → the habit). Focus sessions arrive with M9.
- **Interactions.** Drag to another day / time, resize (snaps to 5 min, stored in `duration_minutes`), drag from the side list «Без даты» (undated tasks; in the day view also the day's tasks that have no time yet), click an empty slot → a small «Новая задача» dialog pre-filled with that day and time (the text understands the quick-add syntax), click an event → the task sheet. Every change goes through the normal task actions, so it is undoable with `Ctrl+Z` and survives a reload.
- **Settings** (Настройки → Календарь): default view, first / last visible hour, grid step (15 / 30 / 60), default block length, weekends, finished tasks, habit overlay. The week start comes from `general.week_start`.
- **Month view** shows at most 3 events per day, then «+N». The week and day grids never hide events: the all-day row simply grows.
- **Width.** The calendar page uses the whole window (the other pages keep a reading column). Events show the task's *name* — the time axis already says when; the exact range is the event's tooltip. **Drag the border between two day headers** (week and month) to change the width of every day column (`calendar.column_width`, the minimum width of one day): wider than the window and the grid scrolls sideways, so every task of the week stays readable. The cursor turns into a resize cursor on a border, a thin line shows the grip on hover and the accent colour while dragging; a **double click** on a border (or dragging back to what fits) returns to «по ширине окна». The panel «Без даты» can be hidden (`calendar.show_unscheduled`) to give the grid more room.
