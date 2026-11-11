# LifeLikeGame — Agent Guide

LifeLikeGame is a **local-first Windows desktop app** (ships as an `.exe`) for setting goals, planning daily tasks, tracking habits, and taking notes. Progress is gamified with XP, levels, skill trees, achievements, and charts. A built-in **AI agent** analyses the user's goals and **proposes** goals, tasks, skill trees, and achievements. The user reviews each proposal before anything is written. Notes are plain Markdown files that can live inside the user's **Obsidian** vault, and the app has its own Obsidian-style graph view.

This repository currently contains **only specifications**. Your job, as the coding model, is to implement the app from these docs. Read this file fully, then the docs it points to, before writing code.

---

## 1. Who the user is & product tone

- A single person using the app on their own Windows 11 PC. No servers, no sign-up, no telemetry.
- The UI language is **Russian** by default. Every string goes through i18n (`ru` is complete, `en` is a secondary locale). Code, comments, commit messages, and identifiers are in **English**.
- The visual tone is **calm, premium, minimal**, in the spirit of Linear, Obsidian, Raycast, or Arc. It must **not** be cartoonish, childish, or noisy. Gamification is expressed through clean typography, thin progress rings, subtle glows, and restrained motion. Confetti, sounds, and big popups are off by default or kept subtle. See `docs/03-design-system.md`.
- **Everything is customizable**: theme, colors, fonts, density, background, layout, sidebar, dashboard widgets, XP values, penalty mode, hotkeys, and so on. When you add a feature, also add its settings.

## 2. Tech stack (fixed — do not swap without updating these docs)

| Layer | Choice |
|---|---|
| Desktop shell | **Tauri 2.x** (Rust stable, MSVC toolchain) — WebView2 on Windows |
| Frontend | **React 19 + TypeScript (strict)** + **Vite** |
| Styling | **Tailwind CSS v4** + CSS variables (design tokens) |
| UI primitives | **Radix UI** primitives (via shadcn/ui-style local components in `src/ui/`) + **lucide-react** icons |
| Motion | **motion** (Framer Motion) — subtle only, respects "reduce motion" |
| Routing | **TanStack Router** (or React Router 7 — pick one at M0 and record it in `docs/decisions.md`) |
| State | **Zustand** (UI/session state) + **TanStack Query** (async data from repositories) |
| Database | **SQLite** via `tauri-plugin-sql` (sqlite feature), SQL migrations embedded in Rust |
| Validation | **zod** for every DB row, settings object, AI tool input, import file |
| Notes editor | **CodeMirror 6** (markdown, wikilink autocomplete) + `react-markdown` + `remark-gfm` for preview |
| Note graph | **sigma.js + graphology** + `graphology-layout-forceatlas2` (web worker) |
| Skill tree | **@xyflow/react** (React Flow) + **elkjs** auto-layout |
| Charts | **Apache ECharts** (`echarts` + `echarts-for-react`) |
| Calendar | **FullCalendar** (MIT packages: daygrid, timegrid, interaction, react) |
| Dashboard grid | **react-grid-layout** |
| Dates | **date-fns** (+ `date-fns-tz`) |
| IDs | **UUID v7** (`uuid` package) |
| i18n | **i18next + react-i18next** |
| Tests | **Vitest** + React Testing Library; `cargo test` for Rust |
| Lint/format | ESLint (typescript-eslint strict) + Prettier; `cargo fmt` + `clippy` |
| Package manager | **pnpm** |

Tauri plugins in use: `sql`, `fs`, `dialog`, `http`, `global-shortcut`, `autostart`, `single-instance`, `window-state`, `opener`, `process`, `log`, `updater` (optional, last milestone). Toasts use the `tauri-winrt-notification` crate directly instead of `tauri-plugin-notification` (clicks and snooze buttons, see `docs/decisions.md`). Secrets go in the **Windows Credential Manager** through the Rust `keyring` crate, exposed as custom commands.

## 3. Repository layout (target)

```
/                         ← repo root (this folder)
├─ CLAUDE.md              ← you are here
├─ docs/                  ← specifications (read before coding)
├─ package.json, vite.config.ts, tsconfig.json, tailwind config, eslint config
├─ src/                   ← React app
│  ├─ app/                ← router, providers, root layout, error boundary
│  ├─ features/           ← one folder per feature (UI + hooks), see docs/features/
│  ├─ domain/             ← PURE TypeScript business logic (no React, no Tauri) — fully unit-tested
│  ├─ db/                 ← SQL client wrapper, repositories, zod row schemas
│  ├─ services/           ← side-effectful services: vault, scheduler, notifications, ai/, backup
│  ├─ ui/                 ← design-system components & theme engine
│  ├─ i18n/               ← i18next setup + locales/ru/*.json, locales/en/*.json
│  └─ lib/                ← tiny generic helpers
├─ src-tauri/
│  ├─ src/                ← main.rs, lib.rs, commands/ (secrets, vault, backup, system)
│  ├─ migrations/         ← 0001_init.sql, 0002_*.sql … (embedded via include_str!)
│  ├─ capabilities/       ← Tauri 2 permission files
│  └─ tauri.conf.json
└─ tests/                 ← cross-feature integration tests (Vitest)
```

## 4. Documentation map — read in this order

1. `docs/00-vision.md`: what the product is, the main user flows, non-goals.
2. `docs/01-architecture.md`: layers, data flow, event bus, file locations, Tauri setup.
3. `docs/02-data-model.md`: complete SQLite schema plus invariants.
4. `docs/03-design-system.md`: tokens, themes, layout shell, components, motion, customization engine.
5. `docs/04-gamification.md`: XP, levels, streaks, penalties, skill progression, cosmetics. **All formulas are here.**
6. `docs/features/*.md`: one spec per screen or feature, each with acceptance criteria.
7. `docs/ai/*.md`: AI agent, free provider router, tools/proposals protocol, prompts.
8. `docs/obsidian.md`: vault format, two-way sync, graph.
9. `docs/build-release.md`: building the `.exe` installer, data paths, backups.
10. `docs/testing.md`: what must be tested and how.
11. `docs/roadmap.md`: **milestones M0–M10**. Implement them in order.

## 5. Working rules for the implementing model

1. **Follow the roadmap order.** Finish a milestone, including its acceptance criteria and tests, before starting the next one. Don't scaffold empty screens for later milestones; a "coming soon" nav item is enough.
2. **Domain logic lives in `src/domain/` as pure functions** (XP calculation, level curve, streaks, recurrence, achievement evaluation, skill unlocks, penalty rules). Inject time through a `now` parameter or a `Clock`. Never call `Date.now()` inside domain code. Every domain module needs unit tests.
3. **The XP ledger is the source of truth.** Never store a mutable "total XP" without a ledger entry. Unchecking a task reverts its XP event. See `docs/04-gamification.md`.
4. **The AI never writes directly.** Every AI write goes through a *proposal* that the user applies, and every applied proposal can be undone. See `docs/ai/tools-and-proposals.md`.
5. **All DB access goes through repositories** in `src/db/repositories/`. Components never write SQL. Every write that touches more than one table runs in a transaction.
6. **Migrations are append-only.** Never edit a migration that has shipped. Add a new one.
7. **No network calls except the AI providers** the user configured, plus the optional updater. Bundle all fonts and assets locally.
8. **Secrets (API keys) never go into SQLite, localStorage, or logs.** Only into the OS keychain through the Rust commands.
9. **i18n everywhere.** No hard-coded user-facing strings. Russian pluralization must be correct (i18next `_one/_few/_many`).
10. **Accessibility basics:** keyboard navigation for all main flows, visible focus rings, `prefers-reduced-motion` respected, contrast AA in all built-in themes.
11. **Performance budgets:** cold start under 1.5 s on a mid-range PC; the Today screen interactive under 300 ms; the note graph smooth at 2,000 nodes; installer under 20 MB.
12. **Record decisions.** When a spec is ambiguous, pick the simplest option that fits the vision, implement it, and append one line to `docs/decisions.md` (create the file if missing) with date, decision, and reason.
13. **Keep docs in sync.** If you change a schema, formula, or behaviour, update the relevant doc in the same change. `README.md` is the user-facing readme **in Russian**: keep it accurate (install, build, run, where data lives) as features land.
14. Before declaring a milestone done, run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `cargo clippy`, and `cargo test`, and run `pnpm tauri dev` to check the app manually.

## 6. Commands (to be created in M0)

```bash
pnpm install
pnpm tauri dev          # run the app in dev mode
pnpm test               # vitest
pnpm seed:demo --install  # two years of demo data as %APPDATA%\com.lifelikegame.app\demo.db (open with LLG_DB=demo.db)
pnpm lint && pnpm typecheck
pnpm ai:eval --mock    # evaluation of the AI scenarios (without --mock: your providers, see docs/ai/prompts.md)
pnpm tauri build        # produce NSIS installer .exe in src-tauri/target/release/bundle/nsis/
```

## 7. Glossary

- **Goal**: a long-term outcome ("Get B2 English by June"). It contains milestones and tasks and can be nested.
- **Milestone**: an ordered checkpoint inside a goal.
- **Task**: an actionable item. It can be scheduled for a day, have subtasks, and be linked to a goal, a milestone, and skills.
- **Habit**: a recurring action with a schedule and a streak.
- **Skill tree / Skill**: a DAG of skills the user is learning. Skills gain XP from linked tasks and habits and unlock when their prerequisites are met.
- **Achievement**: an unlockable badge defined by a declarative criteria DSL (built-in, user-made, or AI-proposed).
- **XP event**: an immutable ledger row. Profile XP, skill XP, and level are all derived from these rows.
- **Proposal**: a batch of operations suggested by the AI, shown as a reviewable diff and applied atomically.
- **Vault**: the folder of Markdown notes, which can be inside the user's Obsidian vault.
- **Day boundary**: the hour when a new "day" starts (default 04:00), for night owls.
