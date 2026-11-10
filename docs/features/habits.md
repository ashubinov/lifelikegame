# Feature — Habits

## Habits page
- **Week grid** (default view): rows are habits and columns are the last 7 days plus today. Each cell is a circle: empty (scheduled, not done), filled (done), half (partial), shield (frozen), or dash (not scheduled). Click toggles it. For count/duration habits, click opens a small stepper popover.
- Each row shows: icon, title, schedule summary ("Пн, Ср, Пт" / "3 раза в неделю"), current streak, best streak, and a 30-day completion %.
- **Detail view** for each habit: a GitHub-style year heatmap (ECharts calendar heatmap), streak history, completion rate by weekday (bar), the value chart for count/duration habits, linked goal/skill, notes per log entry, and a reminder setting.
- Buttons: new habit, archive, reorder (drag), and "AI: suggest habits for my goals".

## Creating a habit
Fields: title, icon/color, kind (boolean/count/duration) + target, schedule (daily / specific weekdays / N times per week / every N days), difficulty, goal, skill, reminder time, and start date.

## Logic (`src/domain/habits/`)
- `isScheduledOn(habit, date)`.
- `occurrencesBetween(habit, from, to)`.
- `computeStreak(habit, logs, today)` (see gamification §4.2).
- `completionRate(habit, logs, range)`: done (and optionally frozen) / scheduled occurrences.
- For `times_per_week`, every day is "allowed", and the week target is shown as "2/3 на этой неделе".
- Logging in the past: allowed for up to 7 days back by default (`habits.backfill_days`). Backfilled logs give XP but **don't** trigger the streak-milestone bonus retroactively unless the streak really reaches the milestone.

## Today integration
Habits due today appear in the Today screen section and in the Dashboard "Habits" widget. A habit with a reminder creates a daily reminder. Clicking the notification opens the app on Today.

## Acceptance criteria
- [ ] All schedule types work, and streaks are correct (unit tests for each type, including DST/week-boundary cases).
- [ ] Freeze consumption at day close.
- [ ] Heatmap and weekday chart render from real data.
- [ ] Count/duration partial logic follows the setting.

## Implementation notes (M3)

What M3 ships and where it differs from the sketch above. Decisions with reasons are in `docs/decisions.md`.

- **Screens.** `/habits` (the week grid), `/habits/<id>` (detail), the «Привычки на сегодня» section of Today, a goal's «Привычки» tab, a sidebar counter (habits still to do today), and palette commands («Новая привычка», «Привычка: …»). The grid has **eight columns: today and the seven days before it** — exactly the default `habits.backfill_days` window; the grid never widens when the setting grows.
- **Cells.** Click ticks a boolean habit; a count / duration habit opens a stepper (−/+, «Выполнено полностью», «Пропустить день», «Сбросить»). Empty circle · filled · half-filled (partial) · shield (frozen) · dashed skip mark · faint dash (not scheduled). A day outside the backfill window, before the start date, or off-schedule is not clickable. A frozen day cannot be edited.
- **Log semantics** (`src/domain/habits/logs.ts`). `value ≥ target` → `done`; any smaller positive value → `partial`; `0` removes the log. `partial` keeps the streak only with `habits.partial_keeps_streak` **and** at least half of the target. `skipped` is a deliberate pass: neutral for streaks, left out of completion rates. `frozen` counts as done for streaks and rates.
- **Schedules** (`schedule.ts`). `daily`, `weekdays`, `every_n_days` (anchored on `anchor_date`, in both directions), `times_per_week` (due **every** day; `weekProgress` gives «2/3 на этой неделе», prorated for a habit that started mid-week; a `frozen` log anywhere in a week covers the whole week). Nothing is due before the habit's start date.
- **Streaks** (`streak.ts`). Occurrence-based for the first three, **weeks** for `times_per_week`. The current day (week) never breaks a streak until it is over. All calendar arithmetic is on `YYYY-MM-DD` strings, so DST changes cannot shift anything (tested across the 2026 changes).
- **Start date.** Migration `0003_habits` adds the nullable column `habits.start_date`; rows without it start on the day they were created.
- **Detail page.** Tiles (current / best streak, 30-day rate, total, freezes), a year heatmap (ECharts calendar), completion by weekday (bar), the value chart (count / duration only, the target as a dashed line), the log with an inline note per entry, and a «Отметить день» dialog (any day in the window, an amount, a note, skip, clear). ECharts is imported module by module and the charts are loaded lazily.
- **Reminders.** `reminder_time` is stored and editable; the scheduler that fires it arrives with M9 (notifications).
- **Not in M3.** «ИИ: подобрать привычки» is live since M8 (a chat that may propose habits); skill XP shares of a habit (M4), the dashboard «Habits» widget (M7).
