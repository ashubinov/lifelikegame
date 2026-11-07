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
- 2026-11-07 — Fonts: Inter (variable) and JetBrains Mono (variable) woff2 taken from the fontsource packages and copied into `src/assets/fonts` with latin + cyrillic subsets only (+ unicode-range) — the UI is Russian; fewer files keeps the installer small.
