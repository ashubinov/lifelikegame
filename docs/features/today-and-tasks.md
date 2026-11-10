# Feature — Today screen & Tasks

## Goal
Make daily planning and execution fast, satisfying, and keyboard-driven.

## Today screen layout
```
┌ Header: "Суббота, 7 ноября" · daily progress ring (done/planned, XP today) · [AI: спланировать день] ┐
├ Quick-add bar (always focused on open with `N` or Ctrl+N)                                           ┤
├ Section: Просрочено (collapsed if empty, red-ish muted accent)                                      ┤
├ Section: Сегодня (tasks with scheduled_date = today, manual order, drag to reorder)                 ┤
├ Section: Привычки на сегодня (compact checklist of habits due today; count/duration habits = stepper)┤
├ Section: Выполнено сегодня (collapsed by default, shows XP earned per item)                          ┤
└ Right column (≥1280px) or bottom: mini calendar timeline of time-blocked tasks · focus timer widget ┘
```

## Quick add (natural-language parsing, `src/domain/parse/quickAdd.ts`)
A single text line is parsed into fields. The recognized tokens are highlighted inline as chips while typing.
- Dates (RU + EN): `сегодня`, `завтра`, `послезавтра`, weekday names (`пн`, `пятница`, `fri`), `через 3 дня`, `12.11`, `12 ноября`, `next week`/`на следующей неделе`.
- Time: `в 18:00`, `18:30`, `at 9am`. Duration: `30м`, `1ч`, `1h30m`.
- Due date (deadline) marker: `до 15.11` / `due fri`.
- Difficulty: `!1`…`!5` (trivial…epic), or the words `легко`/`сложно`.
- Priority: `p1`…`p3`.
- Goal: `@goal-name` (fuzzy autocomplete popover). Skill: `#skill:имя` or `^skill`. Tag: `#tag`.
- Example: `Прочитать главу 3 Rust Book завтра в 19:00 1ч !3 @Rust ^Ownership #чтение`.
- Pressing Enter creates the task. Shift+Enter creates it and keeps the bar open with the same chips. Esc clears the bar.
- Tasks created from Today with no date get today's date by default. The rule is configurable: `tasks.quick_add_default_date = today | none`.

## Task row
- A round checkbox, then the title (inline editable on double-click or `Enter`), then chips: goal (colored dot + name), skills (tiny icons), due date (red if overdue), time, estimate, difficulty (1–5 small bars), and subtask count `2/5`.
- Hover actions: start focus, schedule (date picker), more menu.
- Checking a task triggers the completion animation and the XP float (design §7). Unchecking within 5 s, or with `Ctrl+Z`, reverts it.
- Keyboard: `↑/↓` move the selection, `Space` toggles done, `Enter` opens details, `E` edits the title, `D` sets the date, `T` sets the time, `1–5` sets the difficulty, `Del` deletes (soft), `Ctrl+↑/↓` reorders, `Tab` indents into a subtask of the row above.

## Task detail (side sheet, opens in the right panel)
Fields: title, description (markdown editor, small), status, difficulty, XP preview ("≈ 22 XP": computed live with the current modifiers), priority, scheduled date and time, duration, due date, recurrence, goal, milestone, skills with weights (slider per skill when there is more than one), tags, estimate, subtasks (checklist, inline add), linked notes (+ "create note for this task" → creates a vault note and links it), activity (created, rescheduled N times, completed at), and a "Ask AI to break this down" button (returns a proposal of subtasks).

## Task lists outside Today
- **Inbox**: tasks with no date and no goal (shown in Goals → Inbox and in the command palette).
- **Upcoming**: the next 14 days grouped by day.
- **All tasks**: a filterable table (status, goal, skill, tag, date range, difficulty, source) with saved filters ("Views").

## Rollover (end of day)
Setting `tasks.rollover`:
- `move_to_today` (default): unfinished tasks from past days move to today. `rollover_count` is incremented and the row shows a small "↻3" marker. When `rollover_count ≥ 3`, the row shows a gentle hint, "Задача переносится уже 3 раза — разбить на части или удалить?", with actions: break down with AI, reschedule, or remove the date.
- `keep_overdue`: tasks stay on their date and appear in the "Просрочено" section.

## Recurring tasks
`recurrence` JSON: `{freq:'daily'|'weekly'|'monthly'|'yearly', interval:n, byWeekday?:[1..7], byMonthDay?:[..], until?:date, count?:n, mode:'fixed'|'after_completion'}`.
- `fixed`: instances are generated on schedule (the next 30 days materialized lazily).
- `after_completion`: the next instance is created N units after the previous one was completed.
- Instances link to the template through `recurrence_parent_id`. Editing a template asks "Only this one / All future instances".
- Use the `rrule` npm package or a small custom generator in `src/domain/recurrence.ts`, fully unit-tested.

## Daily capacity
Setting `tasks.daily_capacity_minutes` (default 360). The header ring shows planned estimate minutes versus capacity. When over capacity, the ring turns warning-colored and shows a hint: "План на 7ч 30м при лимите 6ч". The AI day planner respects the capacity.

## Acceptance criteria
- [ ] A task can be added, completed, uncompleted, edited, rescheduled, and deleted without touching the mouse.
- [ ] Quick-add parsing covers every example above in RU and EN (unit tests).
- [ ] Completing a task writes the correct XP events (profile + skill shares). Undo reverts them.
- [ ] Rollover works across several closed days, idempotently.
- [ ] Recurring tasks generate correctly in both modes, with editing of "this vs future".
- [ ] The Today screen is interactive in under 300 ms with 500 tasks in the DB.

## Implementation notes (M1)

What M1 ships and where it differs from the sketch above. Decisions with reasons are in `docs/decisions.md`.

- **Screens.** Today (`/today`), Upcoming, Inbox and All tasks (`/today/upcoming|inbox|all`) share the "Сегодня" sidebar item and a tab bar. All four read ONE query (`useTasksOverview`: open tasks + tasks finished today), so switching tabs never hits the database. Not in M1: the habits section, the mini calendar / focus widget column (M3, M9); "AI: plan my day" (M8) is the button in the header, and the rollover hint of a task that moved 3 times has "Разбить с ИИ" (the task detail has "ИИ: разбить на подзадачи"); recurrence (M3); goal / milestone / skill fields (M2, M4); linked notes (M6).
- **Quick add.** `src/domain/parse/quickAdd.ts`. Chips are shown under the input (not inline). A chip's × leaves its word in the title. Rules: `p1` = critical (3), `p2` = high (2), `p3` = low (0), no marker = normal (1); a weekday name is the next such day strictly after today; a duration token sets both the calendar block length and the estimate; a time without a date means today; `@goal`, `^skill` and `#skill:name` stay in the title when they name nothing that exists.
- **Task row.** Click selects (and follows selection if the detail sheet is open); double-click or `E` renames inline; `D` / `T` open an inline date / time field that understands "завтра", "пт", "12.11", "через 3 дня", "18:30". `Tab` indents under the row above (one level only), `Shift+Tab` outdents. Hover actions: details, reschedule, "more" menu. Rows of a just-finished task linger ~0.7 s so the tick and the XP float are visible.
- **Rollover.** `src/services/dayRollover.ts` runs at start, every minute and on window focus. Closing day D moves open tasks planned for D or earlier to D+1 (`rollover_count` +1 per closed day); `keep_overdue` leaves them under "Просрочено". One `day_closures` row per day makes it idempotent; up to 400 missed days are caught up at once. After 3 carry-overs the row shows the "break it down" hint.
- **Capacity.** A chip beside the day-progress ring (done / planned) shows planned estimate vs `tasks.daily_capacity_minutes` and turns warning-coloured when exceeded.
- **Undo.** In-memory stack of 50 (`src/services/undo.ts`), `Ctrl+Z` / `Ctrl+Shift+Z` (not while a text field has focus). Delete shows a 6 s "Отменить" toast, or a confirmation dialog when `tasks.confirm_delete` is on.
- **Settings added:** `tasks.saved_views` (saved filters of All tasks).

## Implementation notes (M2: goals in the task flow)

- **Quick add.** `@goal` is recognised when it names one of the open (active or paused) goals — fuzzy, case- and ё-insensitive, with `-` and `_` read as spaces. Typing `@` opens a suggestion list (↑/↓, Enter or Tab to pick, Esc closes it before it clears the bar). A picked goal is written as a one-word slug (`@Выучить-английский`) and its chip shows the real title. An `@word` that matches no goal stays in the title. `^skill` (M4) works the same way for skills: it must name an existing skill, `^` opens suggestions, the task's XP is shared with it; typing a name in full and pressing Enter adds the task. The command palette's "create task" does not link goals.
- **Goal page bar.** The Tasks tab of a goal reuses the bar with the goal pinned: every new task joins that goal, and `@words` are ignored there.
- **Task detail.** A "Goal and milestone" section (top-level tasks only) with two linked selects. A task row shows its goal as a chip.
- **Inbox** is unchanged: open, top-level, no date and no goal. A task whose goal was deleted is un-linked and can land there again.
- **All tasks** has a Goal filter (any goal / no goal / one goal). Saved views from before M2 read as "any goal".

## Implementation notes (M3: habits and recurring tasks)

- **Habits on Today.** «Привычки на сегодня» sits between today's tasks and «Выполнено сегодня»: a checkbox per habit due today, a −/+ stepper for count and duration habits, the streak, and «2/3 на этой неделе» for weekly targets. See `features/habits.md`.
- **Model.** A *template* is a hidden task row whose `recurrence` column holds the rule (JSON, `src/domain/recurrence.ts`: `freq`, `interval`, `byWeekday`, `byMonthDay`, `until`, `count`, `mode`, plus the bookkeeping field `generatedThrough`). *Instances* are ordinary tasks with `recurrence_parent_id` set (`source = 'recurrence'`, except the first one). Templates never appear in lists, goal statistics, the inbox or rollover.
- **Making a task repeat** (task sheet → «Повторение» → «Повторять…»): the task itself stays where it is and becomes the first instance; a template is created next to it. A task without a date gets today. Subtasks cannot repeat.
- **`fixed`.** The next 30 days of instances are created up front and topped up by `DayRollover` once per day and at start-up. `generatedThrough` makes this idempotent: a deleted or moved instance is never re-created, and a long absence does not create overdue copies of the missed days. A missed instance **stays on its day** (it is not carried over) and shows under «Просрочено», so a daily chore never piles up on today.
- **`after_completion`.** One instance is open at a time. Finishing it creates the next one `interval` units after the day it was finished (weekday / month-day lists are ignored in this mode); re-opening it (or `Ctrl+Z`) withdraws the follow-up if nobody has touched it. This mode's instances roll over like any task.
- **Only this one / all future.** Editing an instance changes only that instance. «Применить ко всем будущим» copies its title, description, priority, difficulty, XP override, estimate, time, block length, goal / milestone and tags onto the template and every open instance from its date on. Changing the rule replaces the untouched future instances from the new rule (the edited, started or finished ones stay). «Остановить повторение» removes the template and the untouched future instances. All three are undoable.
- **Not copied.** Subtasks of an instance are not repeated.
