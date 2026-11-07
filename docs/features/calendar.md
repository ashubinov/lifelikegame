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
