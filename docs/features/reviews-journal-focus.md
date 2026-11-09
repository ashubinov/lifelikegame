# Feature — Reviews, Journal & Focus

## Daily review (evening)
- Triggered by a reminder at `reviews.daily_time` (default 21:30), or manually from Today ("Подвести итоги дня").
- A modal or page with:
  1. An auto summary: tasks done/planned, XP today, habits done, achievements unlocked today.
  2. Mood 1–5 and energy 1–5 (minimal icon scale, not emoji faces by default).
  3. Questions (configurable list; defaults: "Что получилось сегодня?", "Что помешало?", "Чему научился?").
  4. Top 3 for tomorrow: pick from tasks or type new ones, which are created with tomorrow's date.
  5. Unfinished tasks for today: one-click actions for each one (tomorrow / pick a date / remove date / cancel).
- On save: a `reviews` row, +10 XP once per day, and the content appended to the daily note under the heading `## Итоги дня` (format in `docs/obsidian.md`).

## Weekly review
- Suggested on `reviews.weekly_day` (default Sunday) at the evening time.
- Content: week stats (charts in miniature: XP per day, tasks, habits grid, goal progress deltas), highlights (achievements, level-ups, completed milestones), and the questions "Главная победа недели", "Что не сработало", "Фокус на следующую неделю".
- **AI summary** (if configured): the agent receives the week's aggregated data and the review answers, and returns (a) a 5–8 sentence summary, (b) patterns noticed, (c) 3 concrete suggestions, and (d) an optional **proposal** (reschedule stalled tasks, adjust goals, add habits). The summary is stored in `reviews.ai_summary` and written to `Journal/Weekly/YYYY-Www.md`.
- +40 XP.

## Monthly review
The same pattern with month-level charts. It is saved to `Journal/Monthly/YYYY-MM.md`. +100 XP.

## Journal page
A chronological feed of reviews and daily notes. A calendar strip on top shows mood colors per day. Click a day to open its daily note and review. Filters: type, mood range.

## Focus mode (Pomodoro)
- Start from a task row, the Today widget, the tray menu, or the command palette.
- Settings: focus length (25), short break (5), long break (15), long break every N (4), auto-start breaks, sound at end, "strict" (closing the timer early marks it as abandoned).
- UI: a compact floating timer in the title bar plus an optional **focus overlay** that dims everything except the current task and timer. It has an optional ambient sound player that loops bundled sounds (rain, café, white noise, forest), off by default with volume control. The user can add their own audio files.
- Records `focus_sessions` and grants focus XP (gamification §1.5). The tray icon shows the remaining minutes as a tooltip.

### What already exists (M7)
The dashboard's `focus_timer` widget needed real sessions, so the engine is in place (`src/features/focus/`, see `stats-and-dashboard.md`): start / stop / finish at the planned end / restore after a restart, timestamps instead of ticks, `focus_sessions` rows and the profile XP of gamification §1.5, the `focus.session_started` / `focus.session_ended` events. M9 adds what is described above on top of it: the floating timer in the title bar, the overlay, breaks and the long-break cycle, ambient sounds, "strict", skill shares, the tray tooltip and the Today / palette entry points.

## Acceptance criteria
- [ ] Each review type can be completed once per period. Editing later is allowed and does not grant XP again.
- [ ] Reviews are written to Markdown correctly (round-trip: editing in Obsidian does not break the app).
- [ ] The weekly AI summary works with any configured provider and degrades gracefully without AI.
- [ ] The focus timer stays accurate when the window is hidden (use timestamps, not tick counting).
