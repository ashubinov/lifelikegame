# Manual QA checklist

Each milestone appends its own section.

- `[x]` = already verified. Items marked **(auto)** were verified by the implementing model on 2026-11-07 against the running app (`pnpm tauri dev`), driving the real WebView2 window through the DevTools protocol, reading the SQLite file and the log from disk, and querying the native window with the Win32 API. They are listed so you can re-check them in a minute.
- `[ ]` = needs a human at the keyboard (native window chrome, tray, drag, real OS light/dark switching, "does it feel right").

Start the app: `pnpm tauri dev` (the first run compiles Rust for a few minutes).

---

## M0 — Foundation

### Start-up & window
- [ ] The app opens a single window (1280×800) with **no white flash**, our own title bar and no native frame.
- [ ] The window can be dragged by the title bar; double-click on the title bar maximises/restores.
- [ ] The minimise, maximise/restore and close buttons work with the mouse; the maximise icon switches to "restore" when maximised.
- [ ] The window can be resized from its edges and cannot be made smaller than 960×600.
- [x] **(auto)** After moving/resizing the window and restarting, it reopens at exactly the same position and size (set 120,70 1213×788 → restored identically).
- [ ] Starting a second copy of the app does **not** open a second window; it focuses the first one.

### Tray & close behaviour
- [ ] A tray icon appears (monochrome-ish app icon). Left click hides the window; another left click shows it again.
- [ ] Right click shows the menu «Открыть» / «Выход»; «Открыть» shows the window, «Выход» quits the app completely.
- [x] **(auto)** With «Сворачивать в трей при закрытии» **on** (default), closing hides the window and the process keeps running; showing it again restores the same rectangle.
- [x] **(auto)** With the switch **off**, closing quits the process. The persisted `false` is synced to Rust on the next start too (verified after a restart).
- [ ] The tray tooltip is «LifeLikeGame»; after switching the language to English the menu reads «Open» / «Quit». (The `set_tray_labels` command was verified to succeed; the visible text still needs a look.)

### Themes & appearance
- [x] **(auto)** Settings → Внешний вид shows 8 theme cards with previews; the active one has an accent outline.
- [x] **(auto)** Clicking a card changes the whole UI instantly (no reload), including the title bar and sidebar — checked with Graphite → Бумага.
- [x] **(auto)** Choosing a light theme switches «Режим» to «Светлый»; choosing a dark one switches it back — checked through the cards and through the command palette (Бумага, Графит, Дневной свет, Полночь).
- [ ] «Режим → Как в системе» follows the Windows light/dark setting (change it in Windows while the app is open).
- [x] **(auto, component test)** Arrow keys move and select between theme cards, wrapping around; only the selected card is in the tab order.
- [ ] Focus rings are clearly visible when tabbing through the settings.
- [x] **(auto)** The reset (↺) icon appears next to a changed setting.
- [ ] Clicking ↺ restores the default value.
- [x] **(auto)** Text contrast: every theme passes the WCAG AA tests (`builtin.test.ts`); Graphite and Бумага were also checked by eye in screenshots.
- [ ] Look at the other six themes by eye, especially «Высокий контраст», «Моно» and «Янтарь».
- [x] **(auto)** Fonts: Inter (Latin + Cyrillic subsets) is loaded and used for the UI; no fallback glyphs in screenshots.

### Navigation & shell
- [x] **(auto)** The sidebar lists 14 sections (Главная … Настройки); the current one is highlighted.
- [x] **(auto)** Every section except Настройки shows the calm «Скоро» page (checked Главная and Цели).
- [ ] Page changes fade in softly (150 ms fade + 4 px rise), nothing flashes.
- [x] **(auto)** The title bar shows «LifeLikeGame / <current section>» and follows navigation and the language.
- [x] **(auto)** The sidebar collapse button toggles 220 px ↔ 56 px (icons only); the choice survives a restart.
- [x] **(auto)** A window narrower than 1100 px collapses the sidebar automatically (1150 → 220 px, 1000 → 56 px).
- [x] **(auto)** `Ctrl+J` toggles the right panel (360 px by default).
- [ ] The title-bar panel button toggles it too and shows the pressed state.
- [x] **(auto)** With the resize handle focused, `←` / `→` change the panel width by 16 px and the width is saved (360 → 392 → 376, found in the DB).
- [ ] Dragging the panel's left edge with the mouse resizes it smoothly.
- [x] **(auto)** Below 1200 px window width the panel overlays the page instead of pushing it; `Esc` closes it. At 1400 px it pushes the content.
- [x] **(auto)** `Ctrl+K` (and the title-bar search button's shortcut) opens the command palette; typing «цел» finds «Цели», `Enter` navigates, `Esc` closes.
- [ ] The title-bar search button opens the palette with a mouse click.
- [x] **(auto)** Palette «Тема оформления: …» entries switch the theme.
- [x] **(auto)** `Ctrl+K` works for the Russian keyboard layout (event with `key = "л"`, `code = KeyK`).
- [ ] Press `Ctrl+K` and `Ctrl+J` with a real Russian layout active in Windows.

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
