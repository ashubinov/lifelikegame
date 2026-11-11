# 01 — Architecture

## 1. Big picture

```
┌──────────────────────────── Tauri window (WebView2) ─────────────────────────────┐
│ React UI (features/*)                                                            │
│   │ hooks (TanStack Query / Zustand)                                             │
│   ▼                                                                              │
│ Application services (src/services, src/features/*/actions.ts)                   │
│   │            │                 │                     │                         │
│   ▼            ▼                 ▼                     ▼                         │
│ Domain      Repositories     Event bus           AI service (router → providers) │
│ (pure TS)   (src/db)         (src/services/bus)  via tauri-plugin-http           │
│                │                                                                 │
└────────────────┼─────────────────────────────────────────────────────────────────┘
                 ▼  (Tauri IPC)
┌──────────────────────────── Rust core (src-tauri) ───────────────────────────────┐
│ tauri-plugin-sql (SQLite) │ fs + watcher (vault) │ keyring (secrets) │ tray,      │
│ notifications, autostart, global-shortcut, single-instance, backup commands     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

The Rust side is a **thin native host**. Business logic lives in TypeScript so the implementing model works mostly in one language. Rust is used only for:
- the plugin registration, tray, window behaviour, and single instance;
- `secrets_set` / `secrets_get` / `secrets_has` / `secrets_delete` (M8, `commands/secrets.rs`): API keys in the Windows Credential Manager through the `keyring` crate behind a small `SecretStore` trait (tested on an in-memory store). The account name (`ai-provider-<id>`) is validated in Rust; the webview never gets a list of secrets and `secrets_has` answers without handing the value over;
- `vault_*` commands (M6, `src-tauri/src/vault.rs`, `vault_watch.rs`, `commands/vault.rs`): all vault file access with relative, validated paths; writes only inside the app folder (one confirmed exception: rewriting links in existing `.md` files); atomic writes; `.trash` instead of deletion; a `notify` watcher that emits batched `vault://changed` events. No `fs` plugin is used;
- `avatar_save` / `avatar_read` / `avatar_delete` (M5): store and return avatar bytes in `assets/avatars/` by bare, validated file name;
- `export_text_file` (M7, `commands/export.rs`): the "Export CSV" of the Stats charts. The save dialog is opened in Rust and the text is written (atomically) where the user picked, forced to `.csv`; the webview sends only a suggested name and the text, never a path;
- `db_url` (M7): which database file this run uses — `lifelikegame.db`, or the bare `*.db` file name in the `LLG_DB` environment variable (never a path), so `pnpm seed:demo --install` data can be opened with `LLG_DB=demo.db` without touching the real database;
- `backup_*` / `data_*` / `logs_*` commands (M10, `commands/data.rs` over `data.rs`: `VACUUM INTO` through a read-only sqlx connection, zipping, staged restore applied in `setup` before the frontend opens the DB, the data and log folders); `background_*` (background images/videos in `assets/backgrounds/`); `export_json_file` / `import_json_pick` (the JSON export file, dialogs opened in Rust);
- the embedded SQL migrations.

## 2. Layers & rules

| Layer | Folder | May import | Must not |
|---|---|---|---|
| UI | `src/features/*/components`, `src/ui` | hooks, ui, domain types | call SQL, call Tauri directly |
| Hooks | `src/features/*/hooks.ts` | services, repositories, domain | contain business rules |
| Actions/services | `src/features/*/actions.ts`, `src/services` | repositories, domain, bus | render UI |
| Domain | `src/domain` | other domain modules, `zod`, `date-fns` | import React, Tauri, DB, `Date.now()` |
| Repositories | `src/db/repositories` | db client, zod row schemas | contain gamification rules |

**Every user action that changes data is an "action" function**, for example `completeTask(taskId)`. A typical action:
1. load the needed state through repositories;
2. call pure domain functions to compute the consequences (XP amount, streak update, newly unlocked achievements, skill level-ups);
3. persist everything in **one transaction**;
4. emit domain events on the bus (`task.completed`, `xp.gained`, `level.up`, `achievement.unlocked`, `skill.levelUp`, …);
5. invalidate the relevant TanStack Query keys.

UI effects (toasts, level-up overlay, sounds) **subscribe to the bus**. They are not called from inside actions.

## 3. Event bus
- `src/services/bus.ts`: a small typed emitter (`mitt` or hand-written) with a discriminated union `DomainEvent`.
- Events are also appended to an `activity_log` table (type, payload JSON, timestamp). That table feeds the Stats screen and the achievement engine.
- The achievement engine (`src/services/achievements.ts`) listens to events, recomputes the affected metrics (`features/achievements/measure.ts`), and calls the pure evaluator `domain/achievements/evaluate.ts`. It emits `achievement.unlocked`, `cosmetics.unlocked`, `achievements.changed`; profile edits emit `profile.changed`.

## 4. Data storage

All paths come from Tauri's `appDataDir()`, which on Windows is `%APPDATA%\com.lifelikegame.app\`:

```
%APPDATA%\com.lifelikegame.app\
├─ lifelikegame.db            ← SQLite (WAL mode, foreign_keys=ON)
├─ assets\avatars\            ← user avatar images (cropped, stored as webp/png)
├─ assets\backgrounds\        ← user background images/videos
├─ backups\                   ← auto backups: lifelikegame-YYYYMMDD-HHmm.db (keep last N)
├─ logs\                      ← rotating app log (no secrets, no note contents)
└─ vault\                     ← default notes vault if the user did not choose an Obsidian vault
```

- The DB opens with WAL, `foreign_keys=ON` and a 5 s busy timeout. The app opens ONE connection itself (`src-tauri/src/db.rs`, commands `db_open` / `db_select` / `db_execute` / `db_close`) with exactly these options and keeps it for the life of the process; `tauri-plugin-sql` is used only to apply the migrations and its pool is closed right after; migration files must therefore contain **no PRAGMAs** (they run inside a transaction).
- The plugin resolves `sqlite:lifelikegame.db` inside the app *config* dir; everything else uses the *data* dir. On Windows both are `%APPDATA%\com.lifelikegame.app\`. Rust logs a warning at start-up if they ever differ.
- Migrations: `src-tauri/migrations/NNNN_name.sql`, registered in `tauri-plugin-sql` as a `Vec<Migration>` built with `include_str!`. The plugin applies pending ones (each in its own transaction) the first time the frontend opens the database. A Rust unit test checks the list is 1, 2, 3, … with unique snake_case names and no PRAGMAs; TypeScript tests apply the same files on `better-sqlite3` and check every table/column against `02-data-model.md`.
- Before pending migrations run, `backup.rs` (called from `setup`) copies the DB to `backups/pre-migration-<N>.db` (plus its `-wal`). A `.known-migration` marker records the newest migration number this installation has seen; when the binary knows a newer one and a DB exists, the copy is made (never overwriting an existing backup).

## 5. Repositories
- `src/db/client.ts` defines a raw `SqlDriver` contract (`select`/`execute`, `?` placeholders). `src/db/tauriDriver.ts` implements it over the `db_*` commands (after `Database.load` has applied the migrations); tests implement it over `better-sqlite3` (`tests/utils/sqlite.ts`). `createDbClient(driver)` adds `select<T>(sql, params, schema)`, `selectOne`, `execute` and `transaction(fn)`. `transaction` uses `BEGIN IMMEDIATE … COMMIT/ROLLBACK`, and **every** operation (not only transactions) goes through one async mutex, because the plugin uses a connection *pool*: `BEGIN`/`COMMIT` sent as separate calls are only safe when nothing else runs in between. `fn` receives a `tx` executor that must be used instead of the outer client (the outer client would wait on the mutex forever). Repositories accept a `DbExecutor`, so they work with either. **Rule: inside a transaction, statements run strictly one after another** — the `tx` executor is not behind the mutex, so a `Promise.all` of queries in a transaction makes the pool open extra connections and breaks every later transaction of the session (`cannot commit - no transaction is active`). `tests/db/noConcurrentStatements.test.ts` runs the real services over a driver that counts overlapping statements and fails if two ever overlap.
- `src/db/diagnostics.ts` (`verifyConnectionAffinity`) checks at run time that a transaction stays on one connection (TEMP tables are per-connection); with the single connection it always passes and guards against a regression. It runs at start-up in dev builds and its result is logged.
- Every row is parsed with its zod schema (`src/db/schemas/*.ts`). Booleans are stored as 0/1, timestamps as ISO 8601 UTC strings, dates (day-level) as `YYYY-MM-DD` local strings, and JSON columns as TEXT validated by zod.
- One repository per aggregate: `tasksRepo`, `goalsRepo`, `habitsRepo`, `skillsRepo`, `xpRepo`, `achievementsRepo`, `notesIndexRepo`, `reviewsRepo`, `settingsRepo`, `aiRepo`, `cosmeticsRepo`, `profileRepo`, plus (M7) `statsRepo` (read-only aggregates for the Stats page and dashboard widgets) and `focusRepo` (focus sessions).

## 6. Time handling
- `src/domain/time.ts` defines a `Clock` interface (`now(): Date`), `getLogicalDate(now, dayStartHour, tz) → 'YYYY-MM-DD'`, and helpers for week start (Monday by default, configurable).
- The **logical day** respects `day_start_hour` (default 4). A task completed at 01:30 counts for the previous day.
- A `DayRollover` service runs a check every minute and on window focus. When the logical date changes, it runs the end-of-day routine for the day that just ended: penalty evaluation (if enabled), streak finalization, task roll-over of unfinished "today" tasks according to settings, and a reminder for the review. The routine is **idempotent**: a `day_closures` table records which dates were already closed, so the app catches up correctly after being off for several days.

## 7. Tauri setup
- `tauri.conf.json`: product name `LifeLikeGame`, identifier `com.lifelikegame.app`, window 1280×800 (min 960×600), `decorations: false` with a **custom title bar** (drag region, minimize/maximize/close buttons styled by the theme). Use the native window shadow on Windows.
- Capabilities (`src-tauri/capabilities/default.json`): only what is needed. fs scope = appData plus the vault folder the user selected (added at runtime through the fs scope API). http scope = the configured AI provider base URLs.
- `single-instance`: a second launch focuses the existing window.
- The main window is created **hidden** (`visible: false`, dark `backgroundColor`) to avoid a white flash; the frontend calls the `app_ready` command after the first painted frame to reveal it. If it never does (broken frontend), Rust shows it after 8 s. With `--minimized` (autostart, M9) it stays hidden.
- Close button: **hide to tray** if "minimize to tray" is enabled (default ON); otherwise quit. The close handler lives in Rust and reads an `AtomicBool` that the frontend keeps in sync with `general.minimize_to_tray` (`set_minimize_to_tray`), so closing works even before the webview has loaded. The tray menu has Open and Quit in M0 (Quick add task, Start focus and Pause notifications arrive in M9); its labels are set from the frontend (`set_tray_labels`) so they follow the UI language. Left click on the tray icon shows/hides the window.
- Only the Tauri plugins needed by the current milestone are registered (M0: `sql`, `single-instance`, `window-state`, `log`; M6 adds `dialog` and `opener`; M8 adds `http`, whose capability allows `https://*` and the loopback hosts `localhost` and `127.0.0.1` over http — provider URLs are free text, and the frontend only accepts HTTPS or loopback, `domain/ai/url.ts`); the capability file lists exactly the permissions those need.
- `window-state` plugin: restore size and position.

## 8. Background work
- The app keeps running in the tray, so JS timers in the main webview keep working (the window is hidden, not destroyed). The reminder scheduler (`src/services/scheduler.ts`) lives in JS and checks the `reminders` table every 30 s.
- Heavy work (graph layout, note indexing of large vaults) runs in **Web Workers**.

## 9. Error handling & logging
- A global React error boundary per route shows a calm fallback with a "Copy error details" button.
- Use `tauri-plugin-log`, or a custom Rust command, to write rotating logs. Never log API keys, prompts containing notes, or note contents. Log only event types and IDs.
- Every AI/provider error is mapped to a typed `ProviderError` (`rate_limited`, `auth`, `network`, `bad_request`, `server`, `timeout`, `content_filtered`).

## 10. Undo
- An in-memory undo stack (last 50 actions) for UI-level actions such as deleting a task, uncompleting it, or moving it, triggered by `Ctrl+Z` or the "Undo" button in the toast. Each action that supports undo returns an `inverse()` closure built from the data it changed.
- AI proposals have **persistent** undo (see `docs/ai/tools-and-proposals.md`).
- Deletions are soft (`deleted_at`) for goals, tasks, habits, skills, and notes index entries. A "Trash" in Settings → Data restores or purges them. Items are purged automatically after 30 days (configurable).
