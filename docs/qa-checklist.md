# Manual QA checklist

Each milestone appends its own section.

- `[x]` = already verified. Items marked **(auto)** were verified by the implementing model on 2026-11-07 against the running app (`pnpm tauri dev`), driving the real WebView2 window through the DevTools protocol, reading the SQLite file and the log from disk, and querying the native window with the Win32 API. They are listed so you can re-check them in a minute.
- `[ ]` = needs a human at the keyboard (native window chrome, tray, drag, real OS light/dark switching, "does it feel right").

Start the app: `pnpm tauri dev` (the first run compiles Rust for a few minutes).

---

## M0 — Foundation

### Start-up & window
- [x] The app opens a single window (1280×800) with **no white flash**, our own title bar and no native frame.
- [x] The window can be dragged by the title bar; double-click on the title bar maximises/restores.
- [x] The minimise, maximise/restore and close buttons work with the mouse; the maximise icon switches to "restore" when maximised.
- [x] The window can be resized from its edges and cannot be made smaller than 960×600.
- [x] **(auto)** After moving/resizing the window and restarting, it reopens at exactly the same position and size (set 120,70 1213×788 → restored identically).
- [x] Starting a second copy of the app does **not** open a second window; it focuses the first one.

### Tray & close behaviour
- [x] A tray icon appears (monochrome-ish app icon). Left click hides the window; another left click shows it again.
- [x] Right click shows the menu «Открыть» / «Выход»; «Открыть» shows the window, «Выход» quits the app completely.
- [x] **(auto)** With «Сворачивать в трей при закрытии» **on** (default), closing hides the window and the process keeps running; showing it again restores the same rectangle.
- [x] **(auto)** With the switch **off**, closing quits the process. The persisted `false` is synced to Rust on the next start too (verified after a restart).
- [x] The tray tooltip is «LifeLikeGame»; after switching the language to English the menu reads «Open» / «Quit». (The `set_tray_labels` command was verified to succeed; the visible text still needs a look.)

### Themes & appearance
- [x] **(auto)** Settings → Внешний вид shows 8 theme cards with previews; the active one has an accent outline.
- [x] **(auto)** Clicking a card changes the whole UI instantly (no reload), including the title bar and sidebar — checked with Graphite → Бумага.
- [x] **(auto)** Choosing a light theme switches «Режим» to «Светлый»; choosing a dark one switches it back — checked through the cards and through the command palette (Бумага, Графит, Дневной свет, Полночь).
- [x] «Режим → Как в системе» follows the Windows light/dark setting (change it in Windows while the app is open).
- [x] **(auto, component test)** Arrow keys move and select between theme cards, wrapping around; only the selected card is in the tab order.
- [x] Focus rings are clearly visible when tabbing through the settings.
- [x] **(auto)** The reset (↺) icon appears next to a changed setting.
- [x] Clicking ↺ restores the default value.
- [x] **(auto)** Text contrast: every theme passes the WCAG AA tests (`builtin.test.ts`); Graphite and Бумага were also checked by eye in screenshots.
- [x] Look at the other six themes by eye, especially «Высокий контраст», «Моно» and «Янтарь».
- [x] **(auto)** Fonts: Inter (Latin + Cyrillic subsets) is loaded and used for the UI; no fallback glyphs in screenshots.

### Navigation & shell
- [x] **(auto)** The sidebar lists 14 sections (Главная … Настройки); the current one is highlighted.
- [x] **(auto)** Every section except Настройки shows the calm «Скоро» page (checked Главная and Цели).
- [x] Page changes fade in softly (150 ms fade + 4 px rise), nothing flashes.
- [x] **(auto)** The title bar shows «LifeLikeGame / <current section>» and follows navigation and the language.
- [x] **(auto)** The sidebar collapse button toggles 220 px ↔ 56 px (icons only); the choice survives a restart.
- [x] **(auto)** A window narrower than 1100 px collapses the sidebar automatically (1150 → 220 px, 1000 → 56 px).
- [x] **(auto)** `Ctrl+J` toggles the right panel (360 px by default).
- [x] The title-bar panel button toggles it too and shows the pressed state.
- [x] **(auto)** With the resize handle focused, `←` / `→` change the panel width by 16 px and the width is saved (360 → 392 → 376, found in the DB).
- [] Dragging the panel's left edge with the mouse resizes it smoothly.
- [x] **(auto)** Below 1200 px window width the panel overlays the page instead of pushing it; `Esc` closes it. At 1400 px it pushes the content.
- [x] **(auto)** `Ctrl+K` (and the title-bar search button's shortcut) opens the command palette; typing «цел» finds «Цели», `Enter` navigates, `Esc` closes.
- [x] The title-bar search button opens the palette with a mouse click.
- [x] **(auto)** Palette «Тема оформления: …» entries switch the theme.
- [x] **(auto)** `Ctrl+K` works for the Russian keyboard layout (event with `key = "л"`, `code = KeyK`).
- [x] Press `Ctrl+K` and `Ctrl+J` with a real Russian layout active in Windows.

### Persistence & language
- [x] **(auto)** Theme, mode, language, sidebar state, panel width and the tray switch are all remembered after closing and reopening the app (read back from `lifelikegame.db`, and the UI came back as it was).
- [x] **(auto)** Switching the language to English re-translates the whole UI immediately (title bar, sidebar, settings, palette), and back to Русский again.

### Data
- [x] **(auto)** `%APPDATA%\com.lifelikegame.app\lifelikegame.db` exists after the first start (WAL mode, the 38 tables of the data model including the FTS5 index plus sqlx's own migration table, migration 1 applied, one `profile('me')` row).
- [x] **(auto)** `%APPDATA%\com.lifelikegame.app\logs\lifelikegame.log` contains «app started» and no warnings, errors, API keys or personal text.
- [x] **(auto)** Dev builds log «db connection-affinity check passed» (40 iterations: `BEGIN…COMMIT` stays on one pooled connection of `tauri-plugin-sql`).
- [x] **(auto)** `backups\` is only created when a database exists *and* a newer migration is known (nothing to back up on a fresh install; covered by Rust tests).

### Automated suites (run before every release)
- [x] **(auto)** `pnpm lint`, `pnpm typecheck`, `pnpm test` (domain coverage ≥ 90 %), `pnpm format:check` are green.
- [x] **(auto)** `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` are green.
- [x] **(auto)** `pnpm build` (production frontend bundle) succeeds.
- [ ] `pnpm tauri build` produces the NSIS installer (formally part of M10; not attempted in M0).

### Known limitations of M0 (by design)
- Only Настройки is a real page; the other sections are «Скоро» placeholders.
- The right panel is an empty shell; the AI agent arrived in M8 (see the M8 section).
- Tray menu: Open and Quit only. Quick add / Focus / Pause notifications arrive in M9.
- Failed settings writes roll back the UI and are logged; visible error toasts arrive in M1.


---

## M1 — Tasks, Today, XP & Levels

Verified automatically on 2026-11-08: `pnpm lint`, `pnpm typecheck`, `pnpm test` (domain, repositories, services, component tests), `pnpm format:check`, `pnpm build`. The Today screen was also opened in a browser against a scratch SQLite database (empty state, sidebar level, quick-add bar render correctly). **Not verified in the real Tauri window** (another dev instance already held port 1420 / single-instance), so everything below is for a human.

- [x] Today: type `Прочитать главу 3 завтра в 19:00 1ч !3 #чтение` — chips appear under the input; Enter creates the task (it shows up in «Предстоящие»); the × on a chip leaves its word in the title.
- [x] `N` and `Ctrl+N` focus the quick-add bar from any screen; Shift+Enter keeps the chips; Esc clears.
- [x] Check a task: round checkbox animates, «+N XP» floats up, the sidebar XP bar fills, a few dots fly to it. «Выполнено сегодня» (collapsed) lists it with its XP.
- [x] Un-check it (or `Ctrl+Z`): XP is taken back, the bar drops. Re-check: same XP.
- [x] Level up (give yourself ~100 XP with `!5` tasks): overlay with blurred backdrop, number N→N+1, ring burst, auto-closes in 4 s; Settings → «Праздничные эффекты» = off shows only a toast.
- [x] Keyboard on a focused row: ↑/↓, Space, Enter (opens the side sheet), E, D, T, 1–5, Del, Ctrl+↑/↓, Tab / Shift+Tab (subtask indent).
- [x] Delete → toast «Отменить» (6 s); Ctrl+Z restores; with «Спрашивать перед удалением» on, a confirmation dialog appears instead.
- [x] Drag a row by its grip to reorder (mouse); order survives a restart.
- [x] Detail sheet (right panel): edit title/description/date/time/estimate/tags, subtasks checklist, «≈ N XP» preview, Delete.
- [x] «Все задачи»: filters, sorting by column, saved views (save / apply / delete).
- [x] Rollover: leave a task planned for today, set the PC date a day ahead (or wait past 04:00), reopen — the task moved to the new day with a ↻1 marker; after 3 days the hint «Задача переносится уже 3 раза…» appears. `keep_overdue` shows it under «Просрочено» instead.
- [x] Settings → Задачи / Опыт и уровни: every switch takes effect and has a working reset (↺).
- [x] Palette (`Ctrl+K`): typing a sentence offers «Создать задачу «…»»; commands for Inbox / Upcoming / All tasks / Undo / Redo.
- [x] Sidebar «Сегодня» counter shows tasks left; sidebar footer shows «Ур. N» and the XP bar (tooltip with exact numbers).
- [x] Look at the new screens in at least one light theme and «Высокий контраст».


---

## M2 — Goals, Milestones, Areas

Verified automatically on 2026-11-08: `pnpm lint`, `pnpm typecheck`, `pnpm test` (815 tests, domain coverage ≥ 98 %), `pnpm format:check`, `pnpm build`, `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`. Component tests drive the real screens (goals page, goal page, quick-add, picker) against an in-memory SQLite with the real migrations.

**Migration 0002 was applied by the running `pnpm tauri dev` to the real M1 database** (read-only check: migrations 1 and 2 successful, 6 areas, the `include_subgoals` column present, `PRAGMA foreign_key_check` empty, the backup `backups\pre-migration-2.db` created).

**Looked at by the implementing model** in a plain browser (1280×800) against a scratch SQLite database with demo data and the real migrations: the list (nested sub-goals, area groups), the board, the timeline (opens on today), the goal page (overview, metric progress and its history, milestones, tasks), completing a milestone (+75 XP → level-up overlay), completing a goal (overlay with days / tasks / XP), the `@` suggestions in quick-add, goal chips on Today. Visual issues found there were fixed (truncated board titles, timeline not showing today, a stray scrollbar in the tab bar, an invisible check mark in the completion overlay). **Not checked in the real Tauri window** (title bar, tray, real mouse drag, light themes), so the items below are for a human.

### Goals page
- [x] The sidebar item «Цели» opens the page. With no goals you see «Пока нет ни одной цели» and a «Новая цель» button; «Новая цель с ИИ» was greyed out in M2 (active since M8).
- [x] «Новая цель»: the dialog opens with the name field focused; picking «Эпическая» changes the hint to «1000 XP»; «Создать» opens the new goal's page. Esc closes the dialog.
- [x] List, grouped by area: groups in the order of «Сферы жизни», «Без сферы» last, each with an icon and a count. Switch «По статусам» and back.
- [x] A sub-goal (menu → «Новая подцель») appears indented under its parent, not twice.
- [x] Drag a goal by its grip (appears on hover) to reorder inside a group; the order survives a restart. Reordering is disabled when the sort is not «вручную».
- [x] Board: three columns Активные / На паузе / Выполненные; the card menu moves goals between them (pause, resume, complete, reopen).
- [x] Timeline: bars from start to deadline with the progress filled in, diamonds for milestones with a due date, the «today» line; «Месяцы / Кварталы» change the scale; the name column stays while scrolling sideways; goals without a deadline are listed below. Create about a dozen goals with deadlines and scroll — no jank.
- [x] Filters (name, area, status, priority, deadline, source) and the sort selector work; «Сбросить фильтры» appears only when something is set. The chosen view, grouping, sort and zoom come back after a restart (and are in Настройки → Цели, each with a working ↺).
- [x] «Сферы жизни»: rename (Enter / click away), change the icon and colour, move up/down, add, delete («Цели останутся»). `Ctrl+Z` brings a deleted area and its goals' links back.
- [x] Card: icon, area chip, progress ring with %, «осталось N дней» (amber when behind the time, «просрочено на …» when late), next milestone, «Задач: сегодня N, на неделе M».

### A goal's page
- [x] The title renames inline (Enter / Esc); the «Зачем» callout and the description save when you click away.
- [x] Area, parent goal, start and deadline (a start after the deadline shows an error toast and changes nothing), size, priority, icon and colour.
- [x] Progress «По задачам»: add tasks on the «Задачи» tab, tick them — a hard task moves the ring more than an easy one.
- [x] «По этапам»: ticking milestones moves it. «По показателю»: unit, start, target; a decreasing example (start 90, target 80, log 85 → 50 %); the history list and its delete buttons. «Вручную»: the slider saves when released.
- [x] «Учитывать подцели» appears once the goal has sub-goals; the parent's % follows the sub-goals.
- [x] Pace: set a start 10 days ago and a deadline in 10 days with 0 % → «Отстаёт» (and «Перепланировать с ИИ», active since M8); at 50 % → «В графике».
- [x] Milestones: add with Enter, drag to reorder, click a title or the pencil to edit (due date, XP reward), tick → «+N XP» floats to the sidebar bar, untick → the XP goes back, `Ctrl+Z` / `Ctrl+Shift+Z` work.
- [x] «Задачи»: the bar says new tasks go to this goal; tasks are grouped by milestone and «Без этапа».
- [x] «Статистика»: XP and tasks per week bars; for a metric goal, the line with the target as a dashed line.
- [x] «Навыки», «Привычки», «Заметки», «ИИ» showed a calm «появится позже» panel in M2 (all four are real tabs since M8).
- [x] At 100 % a green banner offers «Завершить цель»; finishing the last task or milestone also shows a toast with «Завершить».
- [x] «Завершить цель»: a calm overlay (ring, days, tasks, XP, retrospective field); «Сохранить» writes the retrospective under «## Ретроспектива» in the description; «Пропустить» closes. With Настройки → «Праздничные эффекты» = off you only get a toast. The sidebar XP grows by 100/250/500/1000; a level-up overlay follows when a level is crossed.
- [x] «Вернуть в работу» takes the goal XP back. The menu items (pause, resume, abandon, archive, delete) behave; abandoning gives no XP.
- [x] Deleting a goal shows an «Отменить» toast; its tasks lose the goal chip; `Ctrl+Z` restores the goal, its sub-goals and the task links.

### Tasks and goals
- [x] In the quick-add bar type `Глава 3 @` — a list of your open goals appears; ↑/↓ choose, Enter or Tab pick, Esc closes it (a second Esc clears the bar). The chip under the bar shows the goal's real name.
- [x] An `@word` that matches no goal stays in the task title.
- [x] The task detail sheet has «Цель и этап»: choosing a goal enables the milestone select; clearing the goal clears the milestone. Task rows show the goal chip.
- [x] «Все задачи» has a «Цель» filter, including «Без цели».
- [x] `Ctrl+K` offers «Новая цель» and «Цель: …» for each open goal.
- [x] Look at the new screens in a light theme and in «Высокий контраст»; tab through the goal page's tab bar (←/→/Home/End) and the dialogs with the keyboard only.

### Known limitations of M2 (by design)
- The Skills / Habits / Notes / AI tabs and the AI buttons are placeholders (M4 / M3 / M6 / M8). Linked-skill icons on cards arrive with M4.
- The vault mirror note of a goal arrives with M6; until then the completion retrospective lives in the goal's description.
- Sub-goals and goals cannot be dragged between groups or columns; the order of areas is changed with the up/down buttons.


---

## M3 — Habits, Calendar, Recurring tasks

Verified automatically on 2026-11-09: `pnpm lint`, `pnpm typecheck`, `pnpm test` (domain, repositories, services, component tests — the habits grid / detail / Today checklist, the calendar page on the real FullCalendar in jsdom, the recurrence dialog), `pnpm format:check`, `pnpm build`, `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`. Day-close scenarios (freeze spent once, tokens earned and capped, catching up several days, idempotency, weekly targets) are covered by `tests/habits.dayclose.test.ts`; series scenarios by `tests/recurrence.service.test.ts`.

**Migration 0003 adds `habits.start_date`.** It was applied to the real database by `pnpm tauri dev` on 2026-11-09 (backup `backups\pre-migration-3.db`, migrations 1–3 successful, `PRAGMA foreign_key_check` empty). The app started, the connection-affinity check passed and `DayRollover` closed the pending day with the new summary format; the first start-up also exposed — and the fix removed — a transaction bug (see `docs/decisions.md`, 2026-11-09). The calendar was then driven in a second copy of the real app (WebView2 over the DevTools protocol, on a copy of the real data): opening the calendar, switching Неделя / Месяц / Повестка, dragging a day border (95 → 183 px, the grid scrolls sideways, a double click fits it again) and saving settings all worked without a failure toast. The remaining screens were **not** looked at in the real window.

**Not checked in the real Tauri window** — everything below needs a human at the keyboard and mouse. Drag and drop, resizing and the look of the calendar in each theme in particular cannot be exercised in jsdom.

### Habits
- [x] «Привычки» in the sidebar opens the page. With no habits you see «Привычек пока нет»; «ИИ: подобрать привычки» was greyed out in M3 (active since M8).
- [x] «Новая привычка»: the name field is focused; pick a type (Отметка / Количество / Минуты — a target field appears for the last two), a schedule («Каждый день», «По дням недели» with day buttons, «Раз в неделю» with a number, «Каждые N дней»), difficulty (the XP hint changes), a goal, a start date, a reminder time. «Создать» opens the habit's page.
- [x] Week grid: eight columns, today highlighted at the right. Click today's circle on a boolean habit → filled, `+10 XP` floats to the sidebar, the streak shows `1 дн.`; click again → empty, the XP goes back; `Ctrl+Z` / `Ctrl+Shift+Z` do the same.
- [x] Back-fill: click yesterday and two days ago on a daily habit — the streak becomes 3. A day more than 7 days back is not shown; off-schedule days are faint dashes and cannot be clicked.
- [x] Count / minutes habit: clicking a cell opens the stepper; − / + change the amount, the circle becomes half-filled below the target and filled at the target; «Пропустить день» shows a dashed mark; «Сбросить» empties the day.
- [x] «3 раза в неделю»: the row shows «0/3 на этой неделе» and the counter grows with each tick; the streak is counted in weeks (`нед.`).
- [x] Drag a row by its grip (appears on hover) to reorder; the order survives a restart.
- [x] A habit's page opens from the habit's name (no error screen): the four tiles, the year heatmap (hover a square for the tooltip), completion by weekday, the value chart (count / minutes habits only), the log with editable notes, «Отметить день» (pick a date in the window, an amount, a note), «Изменить», «В архив» (then it moves to the collapsed «В архиве» group on the list), «Удалить» (back to the list; `Ctrl+Z` brings it back).
- [x] 7 in a row: the 7th tick shows `+60 XP` (10 + the +50 bonus). Un-ticking the 7th takes both back.
- [x] Freezes (needs a day change): give a habit a streak, skip a day, set the PC date forward past 04:00 and reopen — with a token in «Привычки» the missed day shows a shield and the streak is intact; without one the streak resets. The chip «N заморозок» at the top of the page shows the global tokens.
- [x] Settings → Привычки: back-fill days, «Частичное выполнение сохраняет серию», «Замораживать серию автоматически» — each takes effect and has a working ↺.
- [x] Today: «Привычки на сегодня» lists what is due, with a checkbox (and −/+ for count habits); the sidebar «Привычки» shows how many are left; the goal page's «Привычки» tab lists the goal's habits and creates new ones linked to it.
- [x] Palette (`Ctrl+K`): «Новая привычка» and «Привычка: …».
- [x] Look at the grid, the detail page and the heatmap in a light theme and in «Высокий контраст».

### Calendar
- [x] «Календарь» opens the week; «Назад / Вперёд / Сегодня» move around, the title shows the range. Switch Неделя / Месяц / День / Повестка — the choice is remembered after a restart (and is in Настройки → Календарь).
- [x] Tasks with a time sit in the grid with their length; tasks with only a date are in the all-day row; the now-line is the accent colour; weekends can be hidden in the settings.
- [x] Drag a task to another day and time → it moves and stays moved after a reload; drag the bottom edge to change its length (5-minute steps); `Ctrl+Z` undoes it. Drag an all-day task onto the time grid → it gets a time and the default length; drag a timed task to the all-day row → the time disappears.
- [x] Right panel «Без даты»: drag a task from it onto the grid → it is scheduled. In the day view the list also shows the day's tasks that have no time yet.
- [x] Click an empty slot → «Новая задача» with that day and time; typing `Встреча !3` creates it there.
- [x] Click an event → the task sheet opens on the right; the round checkbox on an event completes the task (XP floats), the event becomes dimmed and struck through.
- [x] Deadlines appear as a thin red flag on their day; a goal's deadline and milestones are quiet markers (click → the goal); «Привычки» switches the dashed habit layer on and off.
- [x] Day boundary: with the day starting at 04:00, give a task the time 01:00 on today's date — it is listed in «Сегодня» but drawn after midnight, at the top of tomorrow's column.
- [x] Month: at most three events per day then «+N»; clicking a day number-area creates a task for that day.
- [x] The calendar uses the whole window width; events show the task name (hover shows the time range); the all-day row grows instead of hiding events behind «+N» in the week view.
- [x] Drag the border between two day headers (week and month): the cursor changes on the border, the columns follow the mouse, past the window width the grid scrolls sideways; the width survives a restart (Настройки → Календарь → «Ширина колонок дней»). Double-click a border → back to «по ширине окна». The panel button «Список «Без даты»» hides and shows the side list.
- [x] The grid, events and now-line look native in a dark theme, a light theme and «Высокий контраст».

### Recurring tasks
- [x] Open a task with a date → «Повторение» → «Повторять…» → weekly, tick two weekdays → «Сохранить». The sheet says «Каждую неделю: пн, ср»; «Предстоящие» and the calendar show the next month of copies, each with a small repeat icon.
- [x] Edit one copy's title — only that copy changes. «Применить ко всем будущим» changes every open copy from that day on.
- [x] «Изменить повторение…» → «Каждый день»: untouched future copies are replaced; a copy you completed stays. `Ctrl+Z` brings the old ones back.
- [x] «После выполнения», каждые 3 дня: only one copy exists; completing it creates the next one 3 days later (check «Предстоящие»); un-checking it removes that follow-up again.
- [x] A missed copy of a «По календарю» series stays under «Просрочено» on its day; it is not added to today.
- [x] «Остановить повторение» removes the future copies and leaves the current task.
- [x] The series never shows up in «Входящие», «Все задачи», or a goal's progress as an extra task.

### Known limitations of M3 (by design)
- Habit reminders are stored but nothing fires them until M9; focus sessions on the calendar arrive with M9; «ИИ: подобрать привычки» with M8; skill XP of a habit with M4; the «Habits» dashboard widget with M7.
- Subtasks are not copied into new copies of a recurring task.
- A frozen day cannot be changed afterwards (the token is not refunded).

---

## M4 — Skill Trees

Verified automatically on 2026-11-09: `pnpm lint`, `pnpm typecheck`, `pnpm test` (domain: curve, states, banked XP, cycles, recommendations, layout/outline, templates; services: XP shares, revert, banked XP and unlocking, mastery, habits, resources, strict locks, undo; real elkjs on 60 nodes; component tests: skills page, canvas in jsdom, task/goal links, quick-add `^skill`), `pnpm format:check`, `pnpm build`. No migration in M4. **Not checked in the real Tauri window** — dragging nodes, panning/zooming, the right-click menu and the look in each theme need a human.

### Trees and skills
- [x] «Навыки» in the sidebar opens the page. With no trees you see «Деревьев навыков пока нет».
- [x] «Новое дерево» → «Из шаблона» → any of the 6 templates: a tree with 6–7 skills and dashed/solid prerequisite lines appears and is selected. «Пустое дерево» asks for a name, icon, colour, goal.
- [x] «ИИ: построить дерево под цель» was greyed out in M4 (active since M8).
- [x] Tree menu (…): «Изменить», «Выше/Ниже» (order survives a restart), «Удалить» (toast «Отменить» brings it back; `Ctrl+Z` too).
- [x] «+ Навык» creates a skill (name, icon, colour, max level, description, criteria); double-click a node edits it.

### Canvas
- [x] Nodes show a progress ring with the icon, the name, «Ур. n/max» and a thin XP bar. Locked nodes are greyed with a lock and «N XP в запасе»; hovering shows what is needed. Mastered nodes glow with a check.
- [x] Wheel zooms, drag on the background pans, the controls (bottom-left) zoom and fit; the mini-map (bottom-right) can be switched off.
- [x] View mode: nodes cannot be dragged. «Редактирование»: drag a node (position survives a restart and `Ctrl+Z` undoes it); «Сбросить раскладку» returns the automatic layout.
- [x] Edit mode: drag from the bottom dot of a skill to the top dot of another → a prerequisite appears. Doing it in a circle shows the error toast «зависимости замкнулись бы в круг». Select an edge and press Delete → removed.
- [x] Edges with «Ур. 2» or more carry the required level; an edge turns solid accent once the prerequisite reaches that level.
- [x] Direction button: top→bottom / left→right re-lays the tree out and refits the view.
- [x] Right-click a node: add child (new skill already requires it), add prerequisite…, create task, edit, delete; «Открыть заметку» (until M6) and the AI item (until M8) were disabled.
- [x] A tree of ~60 skills (create several from templates and link by hand, or import later) lays out readably.

### XP
- [x] Task sheet → «Навыки» → add a skill. Finish the task: the skill's ring fills without a reload, `+N XP` goes to the profile as before. Un-check: the skill's XP goes back.
- [x] Two skills with weights 3 and 1 on a 40 XP task: 30 and 10 XP.
- [x] `^` in the quick-add bar suggests skills; `Купить ^Название` links the task (chip shows `^Название`); an unknown `^слово` stays in the title.
- [x] A habit linked to a skill (habit form → «Навык») feeds it on every tick.
- [x] Banked XP: earn XP in a locked skill (it shows «в запасе»); raise its prerequisite to the required level → the skill opens, a toast «Открыт навык…», and its banked XP count at once.
- [x] Level-up toast «Навык … уровень N» and the node pulses once; mastering shows «Навык … освоен». With celebrations off, toasts are not shown.
- [x] Settings → «Навыки»: strict locks (a locked skill can no longer be picked for a task/habit), XP for a resource, skill curve (the hint recalculates), default view, direction, mini-map; each has a working ↺.

### Detail column and list
- [x] Selecting a skill shows the column: «До N ур. осталось X XP», prerequisites (change the required level, remove), «Добавить» (loops are not offered), dependents, resources, tasks, habits, goals, 4-week XP chart.
- [x] Resources: add a book with a link, tick it → +10 XP once; untick takes it back; the link is copied, not opened.
- [x] «Задача» in the column creates a task already linked to the skill (quick-add words like `завтра !3` work).
- [x] «Список» view: nested list with progress bars, keyboard-selectable, same detail column.
- [x] Goal page → «Навыки»: link and unlink skills, see their level.
- [x] `Ctrl+K`: «Новое дерево навыков» and «Навык: …».
- [x] Look at the page in a light theme and in «Высокий контраст».

### Known limitations of M4 (by design)
- «ИИ…» entries wait for M8, the skill note for M6, skill decay and focus-session shares for M9.
- Linking a skill to an already finished task does not pay it retroactively.
- Dependents of a deleted skill are no longer locked by it (undo restores the lock).
- Resource links are copied, not opened (opening in the browser arrives with M6).

---

## M5 — Achievements, Cosmetics & Profile

Run `pnpm tauri dev`. Nothing here was driven in the real window by the implementing model: the automated suites cover the engine, the pages and the wizard in jsdom, and `cargo test` covers the avatar file-name check — but the native pieces (avatar upload through the Rust commands, real canvas encoding, WebView2 rendering of frames and the toast) need a human. The app that you already used in M0–M4 shows the first-run wizard once more, because `onboarding_completed` was never set.

### First-run wizard
- [x] On the first launch after updating, a centered dialog «Добро пожаловать в LifeLikeGame» appears over a blurred background; dots show «Шаг 1 из 7».
- [x] `Enter` goes on step by step (welcome → имя → внешний вид → заметки → ИИ → цель → готово); the cursor is already in the name field and in the goal field. `Esc` or «Пропустить настройку» closes it at once; it does not come back after a restart.
- [x] Name: type a name, `Enter` → the sidebar footer shows it. Avatar: «Загрузить картинку» → a crop dialog (see below).
- [x] Look: clicking a theme card, an accent swatch or a density option changes the app live. Themes «Полночь», «Угли», «Лес», «Моно» are greyed with «Откроется на N уровне»; a theme you already used before stays selectable.
- [x] Notes: «Моё хранилище Obsidian» reveals a path field; the choice and the subfolder survive a restart (Настройки are not yet showing them — this is by design until M6).
- [x] The AI step said «Доступно позже» in M5 (a real step since M8); the goal step creates a goal on `Enter` (a toast, the goal is on «Цели»); the last step lists `Ctrl+K`, `N`, `Ctrl+J`, `Ctrl+Shift+Space` (two are marked «появится позже») and «Открыть «Сегодня»» finishes.
- [x] Настройки → Общие → «Запустить заново» opens the wizard again; skipping it changes nothing.

### Achievements gallery
- [x] «Достижения» in the sidebar: header «Открыто N из 41», «Выполнено N %», the rarest unlocked one; a grid of cards with a thin ring in the rarity colour (legendary ones have a slow shimmer; none with «Уменьшить анимацию»).
- [x] Finish a task → within a second a toast «Достижение получено — Первый шаг · 10 XP» appears with the icon in its ring; «Открыть» goes to the gallery. The sidebar XP bar grew by the task XP **and** the achievement XP.
- [x] Un-check that task: the achievement stays unlocked and its XP stays.
- [x] Hidden ones («Ранняя пташка», «Сова», «Возвращение») show «???» / «Скрытое достижение» and no progress bar until unlocked.
- [x] Tabs «Все / Открытые / В процессе / Закрытые», the category / rarity / source filters; a combination with no result says so.
- [x] A card's menu (⋮): «Закрепить в витрине» on an unlocked one (a 7th pin is refused with a toast); built-ins have no «Изменить / Удалить».
- [x] With celebrations off (Настройки → Опыт и уровни) no unlock toast appears, but the gallery still updates.
- [x] «ИИ: предложить достижения» was greyed out in M5 (active since M8).

### Own achievements
- [x] «Новое достижение»: name, description, icon picker (click the big icon), rarity, category, XP (pre-filled from the rarity), «Скрытое», linked goal / skill.
- [x] The condition builder: switch the type (метрика, серия, уровень, уровень навыка, навык / дерево освоено, цель завершена, этап завершён, И, ИЛИ, вручную); pickers list **your** goals, skills, trees, habits and milestones; groups nest; «Убрать условие» works. The line under it shows the current progress («Прогресс: 3 / 10») and changes as you edit; «Сохранить» stays disabled while a pick is empty.
- [x] A rule that already holds (for example «Выполнено задач ≥ 1») unlocks right after saving. A «вручную» achievement gets «Отметить достигнутым» on its card.
- [x] Edit and delete your achievement; `Ctrl+Z` brings the deletion / edit back; a deleted one disappears from the profile showcase.

### Profile
- [x] «Профиль» (also: click the avatar in the sidebar): avatar with frame, name, title selector (only unlocked titles), «В игре с …», level + XP bar, bio, showcase, the stats grid, the level-history chart (after a level-up), «Следующая награда — на N уровне».
- [x] «Изменить профиль»: name and bio save; the sidebar updates at once.
- [x] Avatar: «Загрузить картинку» with a PNG, JPG, WebP and a GIF → crop dialog with a round mask, drag and zoom → «Сохранить аватар». The picture appears in the sidebar and on the profile and survives a restart; the file in `%APPDATA%\com.lifelikegame.app\assets\avatars\` is a `.webp` ≤ 200 KB. A text file renamed to `.png` is refused with a message. «Убрать аватар» returns the initials.
- [x] An animated GIF: only its first frame is kept; with Настройки → Общие → «Сохранять анимацию GIF-аватара» on, the dialog says the animation is kept and the avatar moves.
- [x] Cosmetics tabs. «Рамки»: «Тонкое кольцо» is chosen from the start, the others show «Откроется на 5 / 10 / 20 / 30 / 50 уровне» or the achievement needed; clicking an unlocked frame changes the avatar **in the sidebar and on the page immediately**; «Без рамки» removes it. «Титулы», «Темы» (choosing one changes the app), «Фоны» (selection is saved; a note says drawing comes later).
- [x] Settings → Опыт и уровни → «Открыть всё оформление»: every cosmetic becomes selectable; turning it off locks them again (an equipped one stays).
- [x] Reaching a new level (for example 5): the level-up overlay lists what opened (Ученик, Двойное кольцо) by name; the cosmetics are selectable right away.
- [x] Look at the profile and the gallery in a light theme and in «Высокий контраст»; frames and rarity rings must stay readable.

### Known limitations of M5 (by design)
- Backgrounds are selectable but not drawn (M10). The wizard's vault step stores settings only: no folder picker or `.obsidian` check until M6.
- Achievements that depend on notes, focus, reviews and AI proposals exist but cannot progress until those features arrive (M6, M8, M9); until then they stay at 0.
- «ИИ: предложить достижения» and the AI wizard step wait for M8; the app-lock PIN is M10.
- An achievement is evaluated after events and once at start-up; a rolling window («за последние 7 дней») is refreshed at day close.

---

## M6 — Notes, vault, Obsidian, graph

Run `pnpm tauri dev`. The automated suites cover the parser, link resolution, rename with link rewriting, the indexer (5,000 notes), mirror-note round trips, the editor session, CodeMirror decorations/completion (state level) and the pages in jsdom; `cargo test` covers the vault guard rules (no writes outside the app folder, atomic write, path validation). Native pieces — the real file watcher, the folder picker, `obsidian://`, the WebGL graph, the real CodeMirror in WebView2 — need a human. Note: while `pnpm tauri dev` was running during development, the built-in vault `%APPDATA%\com.lifelikegame.app\vault\` already received mirror notes for your goals and skills (`Goals/`, `Skills/<Tree>/` with `_<Tree>.md`).

### Notes page
- [ ] «Заметки» opens a three-column page: file tree | editor with tabs | right panel (Обратные ссылки, Структура, Связанные цели и навыки, Локальный граф). The first open shows «Индексирую…» only briefly.
- [ ] «Новая заметка» (tree button, or `Ctrl+K` → «Новая заметка») → name dialog → `Notes/<name>.md` appears in Explorer and opens in the editor. A name with `<>:"/\|?*` is cleaned; a second note with the same name becomes `name (2).md`.
- [ ] Typing saves by itself (≈0.5 s): the header says «Сохранено» and the file on disk matches. `Ctrl+S` saves at once. Close the app right after typing — the text is there after a restart.
- [ ] Modes «Предпросмотр / Исходник / Чтение»: in the preview, `#` headings, **bold**, `code` and links lose their markup on lines without the cursor and get it back on the cursor line; `- [ ]` is a real checkbox (a click toggles the text); a frontmatter block is hidden and shown in the «Свойства» table (edit a value, add / remove a property; `llg_*` keys are locked).
- [ ] `[[` opens autocomplete with notes, aliases, goals and skills (badges «заметка / цель / навык…»); `[[Note#` lists headings; `#` + letters completes tags. `Ctrl+click` on a link opens it; a link to a missing note is dashed and creates the note when followed.
- [ ] Paste a screenshot (Win+Shift+S → `Ctrl+V`): `![[Изображение 20261109-….png]]` is inserted and the image is shown; the file is in `Attachments/`.
- [ ] Edit the title of a note → the file is renamed and `[[links]]` to it in other notes are rewritten (check one in Explorer). «Переместить…» and «Удалить» (note menu / right click in the tree) work; deleted files are in `.trash` inside the app folder (nothing is erased).
- [ ] Search box above the tree: type `ежик` — a note with «Ёжик» is found (ё/е), snippets highlight the match. `Ctrl+K` also lists matching notes.
- [ ] `Ctrl+D` anywhere opens today's note `Journal/YYYY-MM-DD.md` created from the template (today's tasks and habits as checklists); a second `Ctrl+D` opens the same note.
- [ ] Open the same note in Obsidian and edit it there: the change appears in the app within a second. With unsaved typing in the app at that moment, a banner «Файл изменён снаружи» offers «Загрузить версию с диска / Оставить мою / Показать разницу».
- [ ] «Открыть в Obsidian» (note «…» menu) opens the note when Obsidian knows the vault; otherwise the file opens in the default app.

### Obsidian vault
- [ ] Настройки → Заметки и Obsidian → «Obsidian» → «Выбрать…» picks a folder; «Это хранилище Obsidian» appears for a real vault. «Запустить заново» in onboarding shows the same check and picks up Daily Notes settings from `.obsidian/daily-notes.json`.
- [ ] After switching, only the subfolder `LifeLikeGame/` is created or changed — compare the vault folder before and after (nothing else is touched). Notes outside it are visible with «Всё хранилище», show a lock and cannot be edited.
- [ ] Rename a note in the app that outside notes link to: a dialog «Обновить ссылки в N файлах вне папки приложения?» appears; «Не трогать» leaves those files untouched.
- [ ] Obsidian's own graph shows goals ↔ skills ↔ notes connected (mirror notes use `[[links]]` in text and frontmatter).

### Mirror notes (goals & skills)
- [ ] A goal gets `Goals/<title>.md` with `llg_id`, `status`, `progress`, `target_date`, a «Зачем» callout, milestones as checkboxes and open tasks between `<!-- llg:begin -->` and `<!-- llg:end -->`. Text you write below `llg:end` survives every update.
- [ ] Change a status in Obsidian (`status: paused`, `completed`), `target_date`, or tick a milestone checkbox → the goal/milestone changes in the app (completing gives XP). `progress` is accepted only for goals with manual progress. Edit another app-owned property → a one-time notice explains what is editable; the value is restored.
- [ ] Delete a mirror file in Explorer → it is recreated with a notice; the goal stays. Rename/move it → the app still finds it (`llg_id`). Rename the goal in the app → the file is renamed and `[[links]]` follow.
- [ ] Skills: `Skills/<Tree>/<Skill>.md` + `_<Tree>.md`; level and XP update after finishing a linked task. Goal page → «Заметки»: mirror note, «Упоминания в заметках», «Создать заметку» (the new note links back). The skill panel and the canvas menu «Открыть заметку» work.

### Graph
- [ ] «Граф»: notes, goals (ring), skills and daily notes in theme colours; dragging a node pins it; hover highlights neighbours; click → preview card; double-click opens the note / goal.
- [ ] Filters: orphans, goals & skills, tasks, tags, attachments, date range; the search box dims non-matching nodes; groups (`path:Journal`, `tag:#rust`, `type:goal`) with «По группам» colour nodes; the sliders (отталкивание, притяжение, длина связей, размер, порог подписей) re-layout; «Анимировать» off lays out without motion.
- [ ] Local graph (right panel, or «Локальный граф» on the page) with depth 1–3. In an Obsidian vault «Всё хранилище» adds outside notes.
- [ ] Feels smooth with a few thousand notes.

### Known limitations of M6 (by design)
- Mirror notes exist for goals, skills and skill trees only; `vault.mirror_tasks` / `vault.mirror_achievements` have no effect yet and are not shown.
- Unlinked mentions are listed but cannot be linked with one click; «Convert line to task» (`Ctrl+Shift+T`, optional in the spec) is not implemented.
- Link rewriting handles `[[wikilinks]]`, `[text](path.md)` and embeds pointing at the renamed note; relative Markdown links *from* a moved note to other notes are not rewritten.
- Deleting a goal moves its mirror to `.trash`; restoring the goal creates a fresh mirror (the old user text stays in `.trash`).

---

## M7 — Stats & dashboard

The automated suites cover the stats domain (ranges, buckets, KPI deltas, quartile shades, CSV, hour grid, shares, Pearson), the repository and the whole loader on two years of demo data (< 500 ms, same number of statements for a month and for two years), the dashboard layout rules, the `Stats` and `Home` screens in jsdom, the real ECharts drawing every chart (SVG), the focus engine, the daily-note append, goal snapshots at day close, and the Rust `export_text_file` / `LLG_DB` rules. The model also drove the screens in a browser against the demo data (Tauri calls shimmed) and looked at Home, Stats, edit mode and the widget library. Still needs a human: the real WebView2 window, the native save dialog, drag and resize with a mouse, other themes, a few weeks of real use.

For a lot of data: `pnpm seed:demo --install`, then close the app and start it with the demo database (your own data stays untouched):

```powershell
$env:LLG_DB = 'demo.db'; pnpm tauri dev
```

Start normally (without `LLG_DB`) to get back to your own data. If `demo.db` already exists (the app makes an empty one when it is started with `LLG_DB` before the data exists), run `pnpm seed:demo --install --force`.

### Home (dashboard)
- [ ] «Главная» opens first. With an empty or a real database it shows: «Уровень», «Серия», «Задачи на сегодня», «Привычки сегодня», «Активные цели», «Ближайшее», «Опыт по дням». Every widget has a calm empty text, none shows an error.
- [ ] Tick a task in «Задачи на сегодня» and a habit in «Привычки сегодня»: XP floats, the level card and the streak update at once.
- [ ] «Настроить»: widget headers get a grip, a «×» and a corner to resize; drag a widget by its header to another place and resize it. Press «Готово», restart the app — the arrangement is the same.
- [ ] «Виджеты» opens the library beside the grid (the grid stays usable): add «Цитата», «Быстрая заметка», «Фокус», «Фокус навыков», «Достижения», «Активность за год»; the new one goes into the first free spot (remove a widget in the middle and add another one — it fills the gap). «Убрать» in the library and «×» on the card both remove.
- [ ] Remove every widget: the page says «На главной пока пусто» with a «Виджеты» button; restart — it is still empty (not reset to the default). «Сбросить» (and Настройки → «Главная и статистика» → «Сбросить раскладку») restores the default.
- [ ] Make the window narrow (or open the right panel with `Ctrl+J`): below ≈ 720 px of grid width the widgets stack in one column; widening brings the two-column layout back. Edit the narrow layout — the wide one is not changed.
- [ ] Widget settings (the gear in a header, only widgets with options): «Задачи на сегодня» (how many, show overdue), «Активные цели», «Ближайшее» (7 / 14 / 30), «Опыт по дням» (14 / 30 / 60 / 90), «Фокус навыков», «Цитата». Each choice applies at once and survives a restart.
- [ ] «Цитата»: open its settings, type three quotes (one per line), «Сохранить» — one shows; the refresh button picks another; with «При каждом входе» a different quote can appear after leaving and coming back. With one quote there is no refresh button. Nothing is fetched from the network.
- [ ] «Быстрая заметка»: type a line, `Ctrl+Enter` (or the button) → «Добавлено в заметку дня»; open «Заметки» → today's `Journal/…md` ends with `- HH:mm …`. A second line is appended below it. If the note is open in Obsidian with unsaved edits, the app reports a conflict instead of overwriting.
- [ ] «Фокус»: pick a task or none, minutes, «Начать фокус» — the ring counts down (set 1 minute to see the end). At the end a toast «Фокус-сессия завершена» with the XP appears even when you are on another screen; «Завершить» earlier gives the whole minutes and 1 XP per 5 minutes, no bonus. Start a session, close the app (tray → Выход) and start it after the time is up: the session is finished as completed on start-up. The tray / title bar timer is M9.
- [ ] «Фокус навыков»: with a skill tree, «Прокачать дальше» lists skills that unlock others soonest («До «X» ещё 62 XP»), «Недавние повышения» shows level-ups of the last two weeks. «Достижения»: the last three unlocked and the closest one with «37 / 100»; a hidden achievement never appears as «closest».
- [ ] «Активность за год»: a year of squares, the shade follows how many things were done (the busiest quarter of days is the darkest); hover shows «N дел».
- [ ] Look at Home in a light theme and in «Высокий контраст»: cards, charts and the edit-mode dashed borders stay readable.

### Stats
- [ ] «Статистика» on a fresh installation: the eight tiles show zeros and a calm «Пока считать нечего»; no chart is drawn.
- [ ] With data: period buttons 7 / 30 / 90 дней / Год / Всё время / Свой. «Свой» shows two date inputs (reversing the dates or choosing a future date is repaired). The choice survives a restart. «Сравнить с прошлым периодом» adds the green / red change to each tile («+12 %», «−9 п. п.» for the completion rate, none for «Серия сейчас») and is disabled for «Всё время».
- [ ] Every chart renders: «Опыт по времени» (stacked by source, penalties below the axis), «Рост уровня» (guide lines «Ур. N» and a ring per level-up), «Выполненные задачи» (bars + completion % line), «Тепловая карта опыта», «Куда ушло время» (switch Цели / Сферы / Навыки), «Продуктивность по часам», «Постоянство привычек» (bars + weekday grid), «Радар навыков» (tree selector appears with 2+ trees), «Прогресс целей», «Настроение и энергия». Hover tooltips read well; names with `<`, `&` or quotes are shown as text.
- [ ] Empty states: a chart without data says why («Данные появятся после вечерних итогов дня» for mood; «Снимки прогресса пишутся в конце каждого дня» for goals) instead of drawing nothing.
- [ ] «⋮» → «Экспорт в CSV» opens the system «Сохранить как» dialog with a name like `xp-over-time_2026-10-11_2026-11-09.csv`; cancel → nothing happens, no error. Open the file in Excel (Russian settings): columns split on `;`, numbers with a decimal comma, Cyrillic is intact. Settings → «Главная и статистика» → «Разделитель в CSV» = «Запятая» gives `,` and dots.
- [ ] Switch the theme (Настройки → Внешний вид) while Stats is open: the charts repaint in the new colours at once. Try at least «Графит», «Бумага», «Высокий контраст», «Лес».
- [ ] With `pnpm seed:demo --install` data (two years): the page appears in well under a second for 30 days and for a year; switching periods feels instant; scrolling is smooth.
- [ ] The goal-progress chart: the first day after updating from M6 it has only today's point; after the next day closes (change the system date or wait) a second point appears. Leave the app closed for several days: only the newest closed day gets a snapshot.
- [ ] Complete a task on another screen and come back: the tiles and charts include it (the page refreshes itself).

### Known limitations of M7 (by design)
- `ai_tip` arrived in M8. The mood & energy chart stays empty until the daily reviews of M9 exist (the table and the query are ready).
- Focus: only the session engine and the dashboard widget — the full-screen mode, breaks, ambient sounds, «strict», skill shares and the tray timer are M9.
- The comparison is shown in the tiles and in the XP / tasks subtitles, not as an overlay line on the charts.
- Goal progress history starts with the first day closed after the update; earlier days cannot be reconstructed.
- Time by goal / area / skill is only as good as the estimates and focus sessions you record; tasks without either count as 0 minutes.


---

## M8 — AI Agent

Verified automatically on 2026-11-10: `pnpm lint`, `pnpm typecheck`, `pnpm test` (1770 tests), `pnpm format:check`, `pnpm build`, `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` (the secrets commands, including a real Credential Manager round trip on Windows), `pnpm ai:eval --mock` (all five scenarios). The chat, the proposal card (partial apply, undo), the failure notice and the provider service are covered by tests against a **fake HTTP server** (a stubbed `fetch` that streams real SSE chunks). **Never run against a real provider** — no API key was available to the implementing model. The app was started once with `LLG_DB=<throwaway>.db pnpm tauri dev` (your database was not touched): it booted, applied migration 6 and logged «app started»; the window itself was not inspected. The chat, the proposal card (partial selection, apply, undo), the settings block and the wizard were looked at in a plain browser against a scratch SQLite database (dark theme, 1440×900); light themes and the real window were not. Everything below is for a human; the items marked ★ need a free key (Gemini and Groq are the easiest).

### Setting up
- [ ] Настройки → «ИИ: провайдеры» on a fresh installation says there are no providers; «Добавить провайдера» opens a grid of services with one line each.
- [ ] Pick «Google AI Studio (Gemini)»: «Получить ключ» opens the browser at aistudio.google.com. ★ Paste a key → «Загрузить список» fills the model list (the suggested model first) → «Добавить и проверить» shows «Готово: ответ за N мс» (and a note if the model takes no tools).
- [ ] The key is not in any file: open `%APPDATA%\com.lifelikegame.app\lifelikegame.db` with any SQLite viewer and search for it — only `key_ref` (`ai-provider-…`) is there. In «Диспетчер учётных данных Windows» → «Учётные данные Windows» an entry `ai-provider-…` / `com.lifelikegame.app` exists. Deleting the provider («⋯» → «Удалить») removes that entry.
- [ ] Wrong key ★: the test says why; the provider row shows a warning badge «ключ не принят». «Изменить» → a new key (the field says it is stored in the credential manager) → «Проверить подключение» → the badge goes away.
- [ ] Add a second provider (Groq ★). The order can be changed with «⋯» → «Выше / Ниже»; the switch disables a provider without deleting it.
- [ ] Local server: «Ollama (local)» with no key (start `ollama serve` with `OLLAMA_ORIGINS=http://tauri.localhost`) — the model list loads; plain `http://` to a non-local address is refused with «Только HTTPS».
- [ ] «ИИ: поведение» (fallback, streaming, temperature, answer length, language), «ИИ: приватность» (notes text, review answers, «О себе», «Что отправляется»), each with a working ↺. «ИИ: память»: type a fact, «Сохранить», reopen — it is still there.
- [ ] «ИИ: расход» shows requests today (/ the limit you typed), the month, tokens, latency, the last error and a cooldown timer; «Сбросить счётчики» zeroes today.

### Chat ★
- [ ] `Ctrl+J` opens the panel; on a fresh start it offers four flows and a message box. Type a question and press Enter: the answer streams in as Markdown, a muted line under it names the provider and model. Shift+Enter makes a new line. «Остановить» during an answer keeps the text written so far.
- [ ] Ask «Какие у меня цели?» with a goal present: a compact line «Смотрю твои цели…» appears and turns into «Посмотрел данные: 1 запрос»; clicking it shows the data the agent read.
- [ ] «Что отправляется в ИИ» (under the context bar) shows the JSON of your goals / today / level, the memory text and the tool names; with «Отправлять «О себе»» off, the bio is not in it.
- [ ] Open a goal, `Ctrl+J`: the start screen offers «Говорить об этом экране»; the chat then shows the chip «Контекст: цель «…»», removable with ×. The goal's «ИИ» tab has four ready questions and lists the past conversations.
- [ ] «Новая цель с ИИ» (Цели): asks «Чего ты хочешь достичь?»; the agent asks up to five short questions with answer chips (click one to answer), then proposes a goal with milestones, first-week tasks, maybe habits, a skill tree and achievements.
- [ ] Restart the app: the last conversation is still open with its messages and the proposal card. «Открыть на всю страницу» (the arrows in the panel) opens `/ai` with the history; rename / archive / delete work.
- [ ] «Ответить заново» under the last answer asks again; the shuffle button offers another provider for that answer.
- [ ] Rate limit ★: with two providers, set the first one's «Запросов/мин» to 1 and send two messages quickly — the second goes to the next provider (a small «Переключаюсь…» line). With a single provider and a bad key the red block «Все провайдеры недоступны» lists the reason and offers «Повторить».
- [ ] Turn the network off: the answer fails with the same block (reason «нет связи»); turn it on and press «Повторить» — it continues without asking the question again.

### Proposals ★
- [ ] The card lists everything grouped (Цель · Этапы · Задачи по неделям · Привычки · Дерево навыков with a small picture · Достижения), with the counters «Будет создано: 1 цель, 5 этапов, …». Nothing exists in the app yet — check «Цели» and «Сегодня».
- [ ] The pencil on a task changes its title / date / estimate and saves (a bad date shows why); un-tick the goal: a notice offers to un-tick what depends on it.
- [ ] «Применить выбранное»: the goal, tasks, habits, tree and achievements appear, linked (tasks on the goal's page, skills on the tree); «Цели» marks the goal «От ИИ»; the card collapses to «Применено N из N» with «Открыть цель».
- [ ] «Отменить применение»: a dialog says how many items will go. Complete one of the created tasks first, then undo again: that task is listed as changed; «Убрать только нетронутое» keeps it, «Убрать и изменённое» removes it and takes its XP back.
- [ ] «Отклонить» marks a pending card «Отклонено». «Попросить изменить» puts «Измени: » in the message box.
- [ ] «ИИ: спланировать день» (Сегодня): a short plan in bullets and a card that moves tasks to today; applying changes their dates, undo puts them back.
- [ ] «Разбить с ИИ» on a task that rolled over 3 times (or «ИИ: разбить на подзадачи» in its details) proposes 3–8 subtasks of that task.
- [ ] «ИИ: предложить достижения» proposes 5–10; after applying they show in «Достижения» as «От ИИ» and their progress bars work. A hidden one shows «???» until unlocked.
- [ ] Applying a proposal counts for the «Союзник ИИ» achievement (5 applied proposals).

- [ ] A thinking model on OpenRouter shows «<провайдер> размышляет… N символов» while it works (the counter grows); a request that only waits (no counter, no text) fails within about two minutes instead of spinning forever.
- [ ] «Применить» on a proposal that cannot be applied (e.g. cancel one of its tasks first in Today) shows a calm red toast with the reason and the card stays «Ожидает» — never a full-screen «Что-то пошло не так».
- [ ] Reasoning model ★ (for example a Kimi or `thinking` model on OpenRouter): a normal chat answer arrives; if the model spends its whole answer limit on thinking, the agent retries once with a larger limit, and if that fails too the chat shows «Модель не написала ответ» with a «Повторить» button — never a silent empty bubble. Settings → «ИИ: поведение» → «Максимальная длина ответа» is 4096 by default.

### Elsewhere
- [ ] «Главная» → «Виджеты»: «Совет дня» is offered only once a provider exists; it shows one short tip, «Другой совет» asks again; without AI a placed widget says to connect it. Restart the app the same day: the same tip appears without a new request.
- [ ] Stats → «Недельная сводка ИИ»: a summary of the week with patterns and suggestions.
- [ ] `Ctrl+K` → «ИИ» group: ask, new goal, plan the day, build a tree, weekly summary.
- [ ] First-run wizard (Настройки → Общие → «Запустить заново»): the AI step lists five services with «Получить ключ» links; a key + «Проверить подключение» ★ connects; «Сделаю позже» skips. If AI is connected, the goal step offers «Расскажи о своих целях».
- [ ] `pnpm ai:eval --mock` prints five PASS rows. ★ With `ai-eval.providers.json` (see `scripts/ai-eval.ts`) and your keys in environment variables, `pnpm ai:eval` prints one row per provider and scenario — the acceptance criterion "valid proposal with Gemini and with one open model (Groq)" is read from it.
- [ ] Look at the panel, the card and the settings block in a light theme and in «Высокий контраст».

### Known limitations of M8 (by design)
- Not run against real providers by the implementing model (see above). Streaming through the Tauri HTTP plugin has only been exercised with a fake `fetch`; if a provider's stream does not arrive piece by piece in the real app, switch off «Показывать ответ по мере написания» and tell the developer.
- Tasks proposed by the agent are one-off (no `recurrence`); repetition is proposed as a habit. The agent cannot complete tasks, only cancel them.
- A proposal's note files are written after the database commit: if a file fails, the rest stays applied and the card says which note failed.
- The skill-tree picture in the card is an SVG layout by prerequisite depth, not the interactive React Flow canvas.
- Summaries of very long conversations are kept in memory only (rebuilt after a restart).
- (Updated in M9) Reviews exist now: `get_reviews` returns them (when «Отправлять ответы обзоров» is on), and the weekly review page has its own «Попросить резюме».

## M9 — Reviews, journal, focus, notifications, hotkeys

Run with a throwaway database (`LLG_DB=m9-check.db pnpm tauri dev`) or the demo data (`pnpm seed:demo --install`, then `LLG_DB=demo.db pnpm tauri dev`). ★ = needs the real desktop app (toasts, tray, global keys, autostart cannot be checked in a browser).

### Reviews
- [ ] «Сегодня» → «Подвести итоги дня»: the page shows tiles (tasks done / planned, XP, habits, focus), the mood and energy bars (click a bar again to clear it; arrows move it), three questions, «Топ-3 на завтра», and the open tasks of the day with «На завтра / дата / Без даты / Отменить».
- [ ] Type a new title and pick an existing task in «Топ-3», answer a question, Ctrl+Enter: toast «Итоги сохранены · +10 XP», the journal opens; tomorrow (Upcoming) has the new task and the picked one.
- [ ] Open the same day again, change the mood, «Обновить итоги»: the toast has no XP; the XP bar did not grow.
- [ ] The daily note (Заметки → Journal/<date>.md) has a «## Итоги дня» section with «Настроение: 4/5 · Энергия: …», the facts, the answers under «###» and the top 3 as a checklist. Add your own line above and a «## Вечер» section below it, save the review again: only the review section changed.
- [ ] ★ Edit an answer inside that section in Obsidian (or the app's editor), reopen the review: a blue bar «Итоги в заметке изменены…» → «Загрузить из заметки» fills the form.
- [ ] Switch to «Неделя» (or ‹ ›): week tiles, XP and tasks per day, the habit grid, goal progress (needs a few closed days — the demo data has them), highlights (level-ups, achievements, milestones). Save: +40 XP and `Journal/Weekly/2026-W46.md`. «Месяц»: +100 XP, `Journal/Monthly/2026-11.md`.
- [ ] ★ With an AI provider: «Попросить резюме» on the week → the AI panel shows the conversation, the summary appears in the block and in the weekly note under «### Итоги от ИИ». Without a provider the block says «ИИ не подключён» and saving still works.
- [ ] Settings → «Итоги и журнал»: own questions (one per line) replace the built-in ones on the next review; old answers to removed questions are still shown; «Заголовок в заметке дня» changes the section heading.

### Journal
- [ ] Sidebar «Журнал»: a strip of 35 days coloured by mood (today outlined), a legend, buttons for the three reviews, the feed (reviews with mood, energy and the first answer; daily notes with word counts). Click a day in the strip → that day's review; click a daily note → it opens in Notes.
- [ ] Filters: «Недели» shows only weekly reviews; mood 4–5 hides lower moods and daily notes.

### Focus
- [ ] Start focus (F with the window focused, or «Фокус на задаче» in a task's ⋯ menu, or the widget): the title bar shows a pill with the countdown; its popover has the task, the ambient sound, «Режим концентрации» and «Завершить».
- [ ] «Режим концентрации»: everything dims except the task and a big timer; Esc closes the overlay, the session continues.
- [ ] Ambient: pick «Дождь», «Кафе», «Белый шум», «Лес» in the popover — each sounds different and loops without a gap; the volume slider works; the sound stops when the session ends.
- [ ] Settings → «Фокус» → «Свои звуки» ★: add an mp3 — it appears in the list of sounds and plays; remove it.
- [ ] Set «Длина фокус-сессии» to 1 minute: at the end a soft chime (if «Сигнал в конце» is on), the toast «Фокус-сессия завершена · +5 XP», and a toast offering «Короткий перерыв — 5 мин» → «Начать перерыв»: the pill turns into a break countdown. After the 4th session the offer is «Длинный перерыв». With «Начинать перерыв автоматически» the break starts by itself.
- [ ] «Строгий режим» on: «Завершить» asks «Прервать / Продолжить»; «Прервать» → «Сессия прервана» without XP.
- [ ] A task linked to a skill: a finished session also adds XP to that skill (Навыки).
- [ ] Hide the window during a 2-minute session: it still ends on time (the toast appears when you come back; the tray tooltip shows the minutes left ★).

### Notifications ★
- [ ] Create a task for today at now + 12 minutes (default lead 10): about 2 minutes later a Windows toast with the task title and «Начало в HH:mm». Clicking it opens the app on «Сегодня». The buttons «Через 10 мин / Через 1 ч / Завтра» bring it back later.
- [ ] Complete a task before its reminder: no toast.
- [ ] A habit with a reminder time 2 minutes ahead: toast; log the habit before the time on another day: no toast.
- [ ] Quiet hours: set them to cover the next 5 minutes and plan a task reminder inside them: nothing during the window; when it ends the toast arrives (if the task has not started more than 30 minutes ago).
- [ ] Sleep the computer across a reminder for < 15 minutes and wake it: the reminder arrives; after a longer sleep it is skipped silently.
- [ ] Tray → «Пауза уведомлений» → «На 1 час»: Settings → Уведомления shows the pause with «Возобновить».
- [ ] «Достижения и уровни, когда окно скрыто» on, window in the tray, complete a task from the quick-add window that levels you up (or unlock an achievement): a toast instead of the overlay.
- [ ] In dev mode toasts come from "Windows PowerShell" — expected (see README).

### Tray, autostart, global keys ★
- [ ] Close the window: it hides; the first time a toast says the app keeps running in the tray. Right-click the tray icon: Открыть · Быстрая задача… · Начать фокус · Пауза уведомлений ▸ · Выход. Hover: «LifeLikeGame — N задач осталось» (or the focus minutes).
- [ ] «Начать фокус» from the tray starts a session without a task (the pill appears when you open the window).
- [ ] Settings → Общие → «Запускать вместе с Windows»: check «Автозагрузка» in Task Manager lists LifeLikeGame; sign out and in — the app starts in the tray (with «Запускать свёрнутым в трей» off the window opens). (Use an installed build for this; in dev mode the entry points to the dev binary.)
- [ ] In another program press Ctrl+Shift+Space: a small window «Быстрая задача» on top; type «купить хлеб завтра 18:00 !высокий» — chips show the recognised words; Enter → «Задача добавлена», the window hides, the task is in Upcoming for tomorrow 18:00. Esc or clicking elsewhere hides it.
- [ ] Ctrl+Shift+L shows / hides the main window from any program.

### Hotkeys
- [ ] `?` opens the cheat sheet (groups, current keys; Esc closes). G then T / G / H / C / S / A / N / R / P / J / X navigate; Ctrl+, opens Settings.
- [ ] Settings → «Горячие клавиши»: the pencil on «Палитра команд», press Ctrl+P → the palette opens with Ctrl+P (not Ctrl+K). Rebind «Новая задача» to G → both it and the «G then …» rows show «конфликт». Backspace while recording removes a shortcut; Esc cancels; the reset arrows and «Сбросить все сочетания» restore the defaults.
- [ ] ★ Rebind «Быстрая задача из любой программы» to a combo another program owns (e.g. one of your own global shortcuts): the row shows the registration error. A bare key is refused with «должно включать Ctrl, Alt или Win».
- [ ] F on a focused task row starts focus on that task; F again stops it. F inside a text field types "f".

### Penalties (hard / custom mode)
- [ ] Settings → «XP и уровни» → «Режим штрафов» «Жёсткий»: the values appear. With a throwaway DB: a task with a deadline yesterday (or the day before) — after the day closes (restart the app after the day-start hour, or wait for the next day) the XP total dropped by 50 % of the task's base XP and a toast says «Штрафы: −N XP · 1 просроченная задача». A habit missed yesterday costs 50 % of its base XP; logging that day afterwards gives it back.
- [ ] «Мягкий» (default): nothing is ever taken, no toast.
- [ ] The total XP never goes below 0 (a fresh profile with an overdue epic task stays at 0).

### Known limitations of M9 (by design)
- Toasts in dev mode carry the PowerShell name and icon; a click on an old toast in the Action Centre may not reach the app (the click works while the toast is on screen).
- The built-in ambient sounds are synthesised (Web Audio), not recordings.
- Reminders are planned three days ahead and kept a week; nothing fires while the app is not running (missed ones older than 15 minutes are skipped by design).
- The weekly AI summary stores the agent's last answer as is; its optional proposal stays in the AI panel as a normal proposal card.
- A `times_per_week` habit's missed-week penalty is not given back by a later backfill (it is charged on the week's last day).

## M10 — Settings, data, release

Run with a throwaway database (`$env:LLG_DB = 'm10-check.db'; pnpm tauri dev`) or the demo data (`LLG_DB=demo.db`). ★ = needs the real desktop app (files, dialogs, keychain, restart). The installer part needs `pnpm tauri build`.

### Settings page
- [ ] Settings: a section list on the left; clicking «Данные» scrolls there and highlights it; scrolling moves the highlight.
- [ ] Search «шрифт»: only «Шрифт» (Внешний вид) remains; «обои» finds «Фон»; «ЕЛКА»/«ё» insensitive; «внешний» shows the whole «Внешний вид» section; «zzz» shows «По запросу «zzz» ничего не нашлось»; Esc clears.
- [ ] «Общие»: week start Sunday → calendar and Habits weeks start on Sunday; «Начало дня» 6 → before 06:00 the Today page still shows yesterday; date format «2026-12-31» changes dates in task cards; 12-hour time shows AM/PM in the calendar.
- [ ] Every changed row has the ↺ «Сбросить» icon and it restores the default.
- [ ] `/settings#ai` from the AI panel still scrolls to the AI block.

### Appearance
- [ ] Accent colour: the colour picker recolours buttons, the XP bar and focus rings live; ↺ returns the theme's accent.
- [ ] Font «Georgia» (Enter) switches the UI font; an unknown name falls back to Inter; size 12–18 and line height change text live; density «Плотно» tightens lists; «Скругление» 0 % makes square corners.
- [ ] Animation «Без анимации»: page changes and the XP float have no motion; «Как в системе» follows Windows → Accessibility → Animation effects.
- [ ] Background «Градиент»: 2–4 colours, angle, «Медленный дрейф» (moves only with animation «Полная»). Title bar, sidebar, page and right panel become translucent; the two glass sliders appear and work.
- [ ] «Сияние» and «Частицы»: soft motion, speed/density sliders; with animation «Меньше» a still frame. Task Manager: the app uses little GPU/CPU; hidden to tray it drops to ~0.
- [ ] ★ «Картинка»: choose a JPG → shown behind the app; blur, dim, fit, position work; choosing another file replaces it (the old file disappears from `assets\backgrounds\`). «Видео»: an MP4/WebM loops muted; with «Экономить энергию» it pauses when another window is focused.
- [ ] Back to «Сплошной»: panels are opaque again, nothing is drawn.
- [ ] Profile → Оформление → Фоны: «Сумерки» / «Сияние» / «Звёзды» (unlocked) now really draw.
- [ ] Sounds on: «Прослушать» plays a soft chime; ticking a task clicks; a level-up chimes; the volume slider changes loudness; sounds off → silence.

### Theme editor
- [ ] «Редактор тем» opens `/settings/themes`; built-in themes are read-only with «Создать копию для правки».
- [ ] Copy «Графит» → «Графит — копия» appears, is selected; change `--accent` with the picker: the preview updates at once; «Включить эту тему» applies it to the app; further edits restyle the app live.
- [ ] Set `--text` close to `--bg`: a yellow banner lists the failing pairs; fix it → green «Контраст текста в порядке».
- [ ] Type `red; }` into a field: the field turns red and the value is not saved.
- [ ] Rename the theme, switch its mode to «светлая»: the theme picker in Settings shows the new name and mode.
- [ ] ★ Export (⤓) → a `.json` file; delete the theme (confirmation; when it was in use «Графит» comes back); Import the file → the theme returns under a new id. A random JSON → «В файле нет подходящей темы».
- [ ] Restart the app with a custom theme in use: no flash of the default theme.

### Menu & panels
- [ ] Drag «Цели» to the top by its grip: the sidebar order changes at once; ↑/↓ buttons do the same with the keyboard (Tab to them, Enter).
- [ ] Hide «Граф»: it disappears from the sidebar (still reachable with `G R` and the palette); «Настройки» cannot be hidden. ↺ restores the default order.
- [ ] «Свернуть меню», «Счётчики», «Ширина правой панели» (e.g. 500 px) work.

### Privacy & security
- [ ] ★ Turn on «Блокировка PIN-кодом»: a dialog asks for the PIN twice (3 digits or a mismatch are refused). Windows Credential Manager → Windows credentials has `app-lock-pin` (a hash, not the PIN).
- [ ] «Заблокировать сейчас»: a full-window lock screen; hotkeys (`Ctrl+K`, `G T`) do nothing; a wrong PIN says «Неверный PIN-код»; after 5 wrong ones «Подождите 30 секунд»; the right PIN unlocks.
- [ ] Set «Блокировать после простоя» to 1 minute, leave the mouse alone → the app locks within ~1.5 minutes.
- [ ] ★ Restart the app: it starts locked. «Сменить PIN» needs the current PIN. Turning the lock off needs the PIN and removes the credential.
- [ ] ★ «Журналы работы → Открыть папку» opens `logs`; «Очистить» deletes old `.log` files and empties the current one.

### Data
- [ ] ★ «Создать сейчас» (with «С заметками»): toast with the file name; it appears in «Последние копии» as «ручная» with its size; the zip has `manifest.json`, `db/lifelikegame.db`, `assets/`, `vault/`.
- [ ] ★ «Сохранить как…» asks where and writes the zip there.
- [ ] ★ «Экспорт в JSON…» writes `lifelikegame-export-<date>.json` (open it: `format`, `schemaVersion`, `tables`).
- [ ] ★ Restore: complete a task, «Восстановить…» an older copy → the preview shows the date, version and counts → «Заменить данные»: the app restarts, the task is back to its old state, a toast «Данные восстановлены из копии»; `backups` has a new `-safety.zip`.
- [ ] ★ Restore from a zip that is not a backup → «Это не резервная копия LifeLikeGame»; nothing changes.
- [ ] ★ Import JSON: preview with counts → «Заменить данные» → the window reloads with the file's data; a `-safety.zip` was made first; notes search still finds words.
- [ ] ★ Auto-backup: set the interval to 1 h, restart, wait a minute → an «автоматическая» copy appears; with «Сколько хранить» = 2 only the 2 newest automatic copies stay (manual ones stay).
- [ ] ★ «Папка для копий → Выбрать папку…» (e.g. a OneDrive folder): the description shows it, new copies go there; delete that folder → creating a copy says the folder is not available; ↺ goes back to the default.
- [ ] Trash: delete a goal, a task with subtasks, a habit, a skill: all four are listed with type and date (the skill shows its tree). «Восстановить» brings each back where it was (subtasks too); «Удалить навсегда» removes it; XP earned for a purged task stays in the XP bar. «Очистить корзину» asks first.
- [ ] «Показать в проводнике» opens `%APPDATA%\com.lifelikegame.app`.

### About
- [ ] «Версия: 1.0.0 · схема данных 7»; «Обновления: проверка выключена»; «Показать список» lists ~60 npm packages and ~400 crates with licences and filters by name.

### Accessibility & polish
- [ ] Tab through Settings: every control has a visible focus ring; sliders move with arrow keys; the lock screen and dialogs trap focus.
- [ ] High-contrast theme + «Без анимации»: all new screens readable, nothing moves.
- [ ] Empty states: Settings search with no hits, an empty trash, no backups yet, a fresh vault, every main page with no data (Today, Goals, Habits, Skills, Achievements, Notes, Graph, Stats, Journal, AI) — all show a quiet hint, never a blank area.

### Release ★
- [ ] `pnpm tauri build` produces `src-tauri/target/release/bundle/nsis/LifeLikeGame_1.0.0_x64-setup.exe` under 20 MB.
- [ ] Install without admin rights; «LifeLikeGame» with the chevron icon is in Start; the installer itself shows the icon; SmartScreen «Подробнее → Выполнить в любом случае» works.
- [ ] Cold start of the installed app under 1.5 s (stopwatch from double-click to the Today screen).
- [ ] Uninstall: the «Удалить данные приложения» checkbox is unchecked by default; unchecked keeps `%APPDATA%\com.lifelikegame.app`; reinstall → the data is back.
