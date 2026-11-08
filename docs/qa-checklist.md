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
- The right panel is an empty shell; the AI agent arrives in M8.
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
- [x] The sidebar item «Цели» opens the page. With no goals you see «Пока нет ни одной цели» and a «Новая цель» button; «Новая цель с ИИ» is greyed out with a tooltip.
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
- [x] Pace: set a start 10 days ago and a deadline in 10 days with 0 % → «Отстаёт» (and a disabled «Перепланировать с ИИ»); at 50 % → «В графике».
- [x] Milestones: add with Enter, drag to reorder, click a title or the pencil to edit (due date, XP reward), tick → «+N XP» floats to the sidebar bar, untick → the XP goes back, `Ctrl+Z` / `Ctrl+Shift+Z` work.
- [x] «Задачи»: the bar says new tasks go to this goal; tasks are grouped by milestone and «Без этапа».
- [x] «Статистика»: XP and tasks per week bars; for a metric goal, the line with the target as a dashed line.
- [x] «Навыки», «Привычки», «Заметки», «ИИ» show a calm «появится позже» panel.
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
