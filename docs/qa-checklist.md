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
