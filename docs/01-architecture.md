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
- `secrets_*` commands (keyring);
- `vault_*` commands that need a native file watcher (the `notify` crate), if `tauri-plugin-fs` watch is not enough;
- `backup_*` commands (copying the DB with the SQLite online backup API or `VACUUM INTO`, zipping);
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
- The achievement engine (`src/services/achievements.ts`) listens to events, recomputes the affected metrics, and calls the pure evaluator `domain/achievements/evaluate.ts`.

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

- The DB opens with `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;`.
- Migrations: `src-tauri/migrations/NNNN_name.sql`, registered in `tauri-plugin-sql` as a `Vec<Migration>` built with `include_str!`. They run on startup.
- Before running any pending migration, make an automatic backup of the DB.

## 5. Repositories
- `src/db/client.ts` wraps `Database.load('sqlite:lifelikegame.db')` and exposes `select<T>(sql, params, schema)`, `execute(sql, params)`, and `transaction(fn)`. `transaction` uses `BEGIN IMMEDIATE … COMMIT/ROLLBACK` and serializes calls through an async mutex. The plugin has a single connection pool, so overlapping transactions must be queued.
- Every row is parsed with its zod schema (`src/db/schemas/*.ts`). Booleans are stored as 0/1, timestamps as ISO 8601 UTC strings, dates (day-level) as `YYYY-MM-DD` local strings, and JSON columns as TEXT validated by zod.
- One repository per aggregate: `tasksRepo`, `goalsRepo`, `habitsRepo`, `skillsRepo`, `xpRepo`, `achievementsRepo`, `notesIndexRepo`, `reviewsRepo`, `settingsRepo`, `aiRepo`, `cosmeticsRepo`, `profileRepo`.

## 6. Time handling
- `src/domain/time.ts` defines a `Clock` interface (`now(): Date`), `getLogicalDate(now, dayStartHour, tz) → 'YYYY-MM-DD'`, and helpers for week start (Monday by default, configurable).
- The **logical day** respects `day_start_hour` (default 4). A task completed at 01:30 counts for the previous day.
- A `DayRollover` service runs a check every minute and on window focus. When the logical date changes, it runs the end-of-day routine for the day that just ended: penalty evaluation (if enabled), streak finalization, task roll-over of unfinished "today" tasks according to settings, and a reminder for the review. The routine is **idempotent**: a `day_closures` table records which dates were already closed, so the app catches up correctly after being off for several days.

## 7. Tauri setup
- `tauri.conf.json`: product name `LifeLikeGame`, identifier `com.lifelikegame.app`, window 1280×800 (min 960×600), `decorations: false` with a **custom title bar** (drag region, minimize/maximize/close buttons styled by the theme). Use the native window shadow on Windows.
- Capabilities (`src-tauri/capabilities/default.json`): only what is needed. fs scope = appData plus the vault folder the user selected (added at runtime through the fs scope API). http scope = the configured AI provider base URLs.
- `single-instance`: a second launch focuses the existing window.
- Close button: **hide to tray** if "minimize to tray" is enabled (default ON); otherwise quit. The tray menu has Open, Quick add task, Start focus, Quit.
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
