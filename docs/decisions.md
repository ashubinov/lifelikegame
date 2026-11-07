# Decision Log

Append one line per decision: `YYYY-MM-DD — decision — reason`. Never rewrite past entries; supersede them with a new line.

- 2026-11-07 — Tauri 2 + React/TS chosen over Electron — small installer (<20 MB), fast startup; Rust kept minimal so most logic is TypeScript.
- 2026-11-07 — Single local profile, no cloud sync in v1 — privacy and simplicity; full export/import covers migration between PCs.
- 2026-11-07 — Notes stored as Markdown files inside an app subfolder of the user's Obsidian vault (or built-in vault) + own graph view — works with and without Obsidian; never writes outside its folder.
- 2026-11-07 — AI agent proposes, user applies (proposal protocol with undo) — user stays in control; no silent writes.
- 2026-11-07 — Multiple free LLM providers via one OpenAI-compatible adapter + fallback router — free tiers have tight, changing limits.
- 2026-11-07 — Penalty mode configurable, default "soft" (no XP loss) — positive motivation by default, hard mode for those who want it.
- 2026-11-07 — UI language Russian (i18n-ready, English secondary); specs, code and prompts in English — user preference; models follow English instructions more reliably.
- 2026-11-07 — Router: TanStack Router with a code-based route tree — typed routes/params fit strict TypeScript; no file-based codegen needed for ~14 top-level routes.
- 2026-11-07 — Future screens are one shared `ComingSoon` page behind real routes; only Settings is a real page in M0 — reconciles roadmap ("placeholder pages") with CLAUDE.md ("coming soon nav item is enough") without scaffolding empty screens.
- 2026-11-07 — DB transactions go through a single async mutex in `DbClient`; connection affinity of the `tauri-plugin-sql` pool is verified at runtime in M0 — the plugin pools connections, so `BEGIN`/`COMMIT` sent as separate calls could land on different connections. If this proves unreliable, switch to a batch-transaction Rust command and record it here.
- 2026-11-07 — Theme vs mode: picking a theme whose mode differs from `appearance.mode` also switches the mode (unless mode is `system`); with `system` the selected theme is used if it matches the OS scheme, otherwise `graphite` (dark) / `daylight` (light) — keeps "light/dark/system" and "8 themes with their own mode" consistent.
- 2026-11-07 — `appearance.motion` gets a third value `system` (default, follows OS `prefers-reduced-motion`) in addition to full/reduced/none — the spec says "default follows the OS" but lists only three values.
- 2026-11-07 — Tables follow the column lists in `02-data-model.md` literally; `created_at`/`updated_at` are added only where listed (e.g. not on `xp_events`, `level_history`, `day_closures`) — the column lists are declared "the contract".
- 2026-11-07 — `profile('me')` is inserted by `0001_init.sql`; `areas` and `cosmetics` are seeded by later migrations (M2, M5) — profile must always exist, while seeded content belongs to the feature that owns it.
- 2026-11-07 — `minimize_to_tray` is mirrored into a Rust `AtomicBool` (synced from the setting) and the close handler lives in Rust — closing works before the webview/JS is loaded. The M0 tray menu has only Open and Quit; Quick add / Focus / Pause arrive with M9.
- 2026-11-07 — Only Tauri plugins needed by the current milestone are registered (M0: sql, single-instance, window-state, log, opener); the rest (fs, dialog, http, notification, global-shortcut, autostart, process, updater) are added with the milestone that uses them — smaller attack surface, least-privilege capabilities.
- 2026-11-07 — Built-in themes live in code (`src/domain/theme`); the `themes` table holds only user-created themes, with `tokens` = `{"mode":"dark|light","values":{…}}` — the table has no `mode` column and built-ins never need to be migrated.
- 2026-11-07 — No SQL `CHECK` constraints on enum columns (only on 0/1 flags and stable numeric ranges); zod enforces enums — adding an enum value (e.g. a new goal status) then never requires an SQLite table rebuild.
- 2026-11-07 — `xp_events.amount` is protected by a DB trigger (UPDATE of `amount` aborts); reverting uses `reverted_at` — enforces invariant 4 below the application layer.
- 2026-11-07 — `notes.file_mtime` is INTEGER epoch milliseconds (not ISO text) — it is compared with file-system mtimes; all `*_at` columns stay ISO-8601.
- 2026-11-07 — FTS5 `unicode61` does not fold Cyrillic ё/е (verified by test), so the M6 indexer must normalise ё→е in indexed text and queries — spec's tokenizer kept as is; normalisation is a documented requirement in `02-data-model.md`.
- 2026-11-07 — Habit "start date" (habits.md "Creating a habit") has no column in `02-data-model.md`; left open for M3 (either `created_at` is used or a migration adds `start_date`) — schema column lists are the contract and are not extended speculatively.
- 2026-11-07 — Only the Tauri plugins `sql`, `single-instance`, `window-state`, `log` are registered in M0; `opener` (listed earlier) is deferred to M6 (Obsidian links) — nothing in M0 uses it. A one-time "minimized to tray" hint notification waits for the `notification` plugin (M9).
- 2026-11-07 — Pre-migration backup is implemented in M0 in Rust (`backup.rs`): a `.known-migration` marker plus a copy to `backups/pre-migration-<N>.db` when the binary knows a newer migration than the installation has seen — `tauri-plugin-sql` migrates lazily from JS, so the copy must happen earlier, in `setup`.
- 2026-11-07 — TypeScript pinned to 6.0.x: `typescript-eslint` 8 supports TS < 6.1 only, and TS 7 (native compiler) has no compatible compiler API for it yet; revisit when typescript-eslint supports TS 7.
- 2026-11-07 — Review question lists default to `[]` ("use localized built-in questions") so the settings schema stays language-neutral; the reviews UI falls back to i18n defaults when the list is empty.
- 2026-11-07 — Fonts: Inter (variable) and JetBrains Mono (variable) woff2 taken from the fontsource packages and copied into `src/assets/fonts` with latin + cyrillic subsets only (+ unicode-range) — the UI is Russian; fewer files keeps the installer small.
