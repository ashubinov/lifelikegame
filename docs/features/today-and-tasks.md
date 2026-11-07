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
