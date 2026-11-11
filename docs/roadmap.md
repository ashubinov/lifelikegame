# Roadmap — Milestones M0 … M10

Implement the milestones in order. Each milestone ends with: all acceptance criteria from the referenced docs checked, tests green, `docs/qa-checklist.md` updated, and the app runnable via `pnpm tauri dev`. Small vertical slices beat broad scaffolding.

---

## M0 — Foundation
**Scope**
- Tauri 2 + React 19 + TS strict + Vite + Tailwind v4 + pnpm project at the repo root. ESLint, Prettier, Vitest, and Rust fmt/clippy configured.
- Custom title bar, app shell (sidebar, main, right panel), router with placeholder pages for the sidebar items, and the command palette skeleton.
- Design tokens + ThemeProvider + the 8 built-in themes + a basic theme switcher. Bundled fonts.
- i18n setup (ru/en) with the namespaces `common`, `nav`, `tasks`, … 
- SQLite through tauri-plugin-sql, a migration runner with `0001_init.sql` holding the **full schema from `02-data-model.md`** (the schema is created up front, while the features come later), the DbClient abstraction + better-sqlite3 test adapter, repositories for settings/profile, and the zod settings schema with defaults.
- Event bus, Clock, logical-date helpers (+ tests).
- Tray + single instance + window state + minimize to tray.
- `docs/decisions.md` started.
**Done when:** the app launches, themes switch live, settings persist across restarts, and tests run.

## M1 — Tasks, Today, XP & Levels
- Tasks repo + actions (create/edit/complete/uncomplete/delete/reorder/subtasks), quick-add NL parser, Today screen, task detail sheet, inbox/upcoming/all-tasks views.
- XP ledger, level curve, XP bar in the sidebar, XP float animation, level-up overlay, `level_history`.
- Global streak (basic), DayRollover with rollover of tasks and `day_closures`.
- Undo stack + toasts.
- Docs: `features/today-and-tasks.md`, `04-gamification.md` §1.1, §2, §4.1.

## M2 — Goals, Milestones, Areas
- Goals list/board/timeline, goal detail, milestones, progress modes, pace, sub-goals, areas, goal completion XP/overlay.
- Task ↔ goal/milestone linking in quick-add (`@goal`) and the detail sheet.
- Docs: `features/goals.md`.

## M3 — Habits & Calendar
- Habits CRUD, schedules, logs, streaks, freezes, heatmap, Today integration, habit XP + streak bonuses.
- Calendar (week/month/day/agenda) with drag and drop and time-blocking.
- Recurring tasks.
- Docs: `features/habits.md`, `features/calendar.md`, gamification §1.3, §4.

## M4 — Skill Trees
- Trees/skills/edges CRUD, React Flow canvas with elkjs layout, node states, skill XP shares from tasks/habits, banked XP, templates, list view, skill detail panel.
- Docs: `features/skill-tree.md`, gamification §1.2, §3.

## M5 — Achievements & Cosmetics & Profile
- Achievement DSL + evaluator + metrics registry + event-driven engine, ~40 built-ins (ru/en), gallery, editor with criteria builder, unlock toast.
- Cosmetics (frames, titles, unlockable themes/backgrounds), profile page, avatar upload/crop, showcase.
- Onboarding wizard (the AI step shows "available later" until M8).
- Docs: `features/achievements.md`, `features/profile-and-onboarding.md`, gamification §6.

## M6 — Notes, Vault, Obsidian, Graph
- Vault selection (built-in / Obsidian), app folder structure, indexer worker + FTS5, file watcher, the notes page with CodeMirror live preview, wikilinks/backlinks/tags/attachments, daily notes, templates.
- Entity mirror notes with generated zones and two-way rules.
- The graph page (sigma + graphology + force-layout worker) with filters, groups, local graph, and the entire-vault scope.
- Docs: `features/notes-and-graph.md`, `obsidian.md`.

## M7 — Stats & Dashboard
- Stats page with all charts + KPI tiles + range compare + CSV export.
- Dashboard widget grid with all widgets (except `ai_tip` until M8).
- `pnpm seed:demo` and a performance pass.
- Docs: `features/stats-and-dashboard.md`.

## M8 — AI Agent
- The secrets commands (keyring), the provider adapter, presets, the "Add free provider" wizard, model listing, test, the router with fallback/cooldowns/usage, and the usage panel.
- The AI panel and page, conversations, streaming, tool loop, read tools, proposal tools, the proposal card (edit/apply/revert/expire), memory, context preview, and all modes from `ai/prompts.md`.
- Entry-point buttons across the app. The onboarding AI step and the `ai_tip` widget.
- `pnpm ai:eval`.
- Docs: `ai/*.md`.

## M9 — Reviews, Journal, Focus, Notifications, Hotkeys
- Daily/weekly/monthly reviews (+ the AI weekly summary), the journal page, focus mode with ambient sounds, the reminder scheduler + notifications + quiet hours, the global quick-add window, autostart, the hotkeys registry with rebinding and cheat sheet.
- Gamification penalties in hard/custom modes (they need DayRollover + habits + skills to be complete).
- Docs: `features/reviews-journal-focus.md`, `features/notifications-tray-hotkeys.md`, gamification §5.

## M10 — Customization polish, Data, Release
- Full settings page per `features/settings.md` with search. The theme editor with export/import. Backgrounds (gradient/mesh/particles/image/video). Sidebar customization. Sounds.
- Backup/export/import/restore, trash, app lock PIN.
- Accessibility pass, performance pass against the budgets in CLAUDE.md, empty states everywhere, final RU copy review.
- Installer (NSIS), icon, README (RU) with install/build steps, optional updater.
- Docs: `03-design-system.md`, `build-release.md`.

---

## After v1 (ideas backlog — do not implement unless asked)
- Optional encrypted cloud backup to a user-chosen folder (OneDrive/Dropbox folder sync).
- A companion Obsidian plugin that shows the XP bar and today's tasks inside Obsidian.
- Import from Todoist, TickTick, or Habitica (CSV/JSON).
- Voice quick-add (local Whisper).
- Local LLM bundle (Ollama auto-detect + one-click model pull).
