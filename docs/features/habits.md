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
