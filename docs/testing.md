# Testing & Quality

## Layers
1. **Domain unit tests (Vitest)**: `src/domain/**/*.test.ts`. Target ≥ 90% line coverage for `src/domain`. All formulas, streaks, recurrence, quick-add parsing, achievement DSL evaluation, skill states/cycles, goal progress/pace, rollover/penalties, settings schema defaults.
2. **Repository tests**: run against a real SQLite in Node using `better-sqlite3` behind the same `DbClient` interface (create an adapter so repositories don't depend on the Tauri plugin directly). Apply the real migration SQL files. This covers SQL correctness, transactions, and invariants.
3. **Service/integration tests**: `tests/` scenarios through actions with a fake clock, for example: "create goal → add tasks → complete over 10 simulated days → assert XP, level, streak, achievements, day closures". Also an AI proposal apply/revert test with a fixture, and a vault sync test with a temp directory (mirror notes, user-zone preservation, external edits).
4. **Component tests**: React Testing Library for complex components (quick-add chips, proposal card editing, criteria builder, task row keyboard behaviour).
5. **AI tests** (M8): the router with mocked providers (429 / 5xx / timeout / no-tools, `src/services/ai/router.test.ts`), the OpenAI-compatible adapter over a fake `fetch` with real SSE chunking, the agent turn with a scripted router (tool loop, JSON mode, recovery, stop), proposal validation (`src/domain/ai`), apply / revert on SQLite with a 55-operation fixture (`tests/ai.proposals.test.ts`), the provider service (keys never reach the database), and an end-to-end panel test (`src/features/ai/components/AiPanel.test.tsx`: stream → tool call → card → partial apply → undo). `pnpm ai:eval --mock` runs the evaluation scenarios against a scripted model in `tests/ai.eval.test.ts`.
6. **Rust tests**: `cargo test` for secrets commands (with a mock keyring backend), backup, and the cycle-free migration list.
7. **Manual QA checklist per milestone**: keep `docs/qa-checklist.md`, appended by each milestone with its manual checks (visual themes, tray, notifications, global hotkey, Obsidian open).

## Test utilities
- `FakeClock` with `advanceDays(n)` and `setTime(...)`.
- Factories: `makeTask()`, `makeGoal()`, `makeHabit()`, `makeSkillTree()` with sensible defaults.
- `pnpm seed:demo`: a realistic 2-year dataset generator for performance and visual checks (`scripts/lib/demoData.ts`, deterministic for a seed). It writes a separate database file — `--install` puts it into the app's data folder as `demo.db`, opened with `LLG_DB=demo.db`; the real database is never touched. The Stats page budget (< 500 ms on two years) is asserted in `tests/stats.load.test.ts` together with a "same number of statements for a month and for two years" guard; `pnpm tsx scripts/profile-stats.ts` times every query.
- Charts: component tests mock ECharts for structure (the mock must export `chartRuntime`); `StatsCharts.render.test.tsx` runs the REAL ECharts as SVG (`chartRuntime`) over every Stats chart option and fails on an unregistered chart type or a rejected option.

## CI (optional, GitHub Actions if a repo is created)
Windows runner: install pnpm, Rust, and deps → lint → typecheck → test → `cargo clippy -- -D warnings` → `cargo test` → `tauri build` (artifact upload on tags).

## Code quality rules
- TypeScript `strict`, `noUncheckedIndexedAccess`, no `any` (use `unknown` + zod).
- No floating promises (eslint rule). All async errors are handled and surfaced through toasts.
- Components ≤ ~250 lines. Split them into subcomponents and hooks.
- No business logic in components. Keep strict layer boundaries (enforce with `eslint-plugin-boundaries` or import-path lint rules).
- Commit per logical step. Keep the app runnable after each commit.
