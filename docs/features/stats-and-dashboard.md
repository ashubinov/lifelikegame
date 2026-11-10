# Feature — Stats & Dashboard

Implemented in M7. Domain logic is in `src/domain/stats/` and `src/domain/dashboard/` (pure, tested), queries in `src/db/repositories/statsRepo.ts`, screens in `src/features/stats/` and `src/features/dashboard/`, shared chart plumbing in `src/ui/charts/`.

## Dashboard (Home)
A customizable widget grid (react-grid-layout 2.x, 12 columns, row height 40 px). **"Настроить"** switches to the edit mode: widgets get a drag handle (their header), a resize corner and a remove button; **"Виджеты"** opens the widget library (a panel beside the grid, not a modal) with add / remove for every widget; **"Сбросить"** returns to the default layout; **"Готово"** leaves the mode.

Layouts are saved in `settings.dashboard.layout` as `{ [breakpoint]: [{i, x, y, w, h}] }`:
- Two breakpoints by the width of the grid container: `lg` (≥ 720 px, 12 columns) and `sm` (below that, one full-width column). A breakpoint the user never edited is derived from the other one in reading order.
- Positions are stored only when a drag or a resize *ends* (never on the library's own re-compaction). An empty saved layout means "the user removed everything" (the page shows an invitation to add widgets), not "use the default"; the default applies only when nothing is saved.
- A new widget takes the first free spot (rows from the top, columns from the left), so a gap left by a removed widget is filled first. One instance of each widget.
- Saved ids that no longer exist are dropped; sizes are clamped to each widget's minimum.

Widgets (each one is a self-contained component; those with options have a small settings popover in the header):

| widget | content | options (`dashboard.widgets`) |
|---|---|---|
| `level_card` | avatar, level, XP bar, title, XP today / this week | — |
| `streak` | global streak, record, freezes in stock, whether today already counts | — |
| `today_tasks` | the next tasks of the day (overdue first), checkable in place | how many (5–10), show overdue |
| `habits_today` | today's habits checklist (the same rows as on Today) | — |
| `active_goals` | up to 5 active goals with a progress ring, pace and days left, most urgent first | how many (1–5) |
| `upcoming` | deadlines of tasks, milestones and goals in the next N days | horizon 7 / 14 / 30 days |
| `xp_chart` | XP per day (bars) | last 14 / 30 / 60 / 90 days |
| `activity_heatmap` | a year of days with finished tasks and habits (quartile shades) | — |
| `skill_focus` | what to practise next (skills that unlock others soonest) + level-ups of the last 14 days | how many (1–5) |
| `recent_achievements` | the last 3 unlocked + the not-hidden one closest to unlocking | — |
| `quick_note` | textarea → appends `- HH:mm text` to today's daily note (created from the template if missing); `Ctrl+Enter` | — |
| `focus_timer` | pick a task (or none) and minutes, start / finish a focus session; counts down from timestamps | length comes from `focus.length_minutes` |
| `quote` | one of the user's own quotes, rotating (nothing is fetched); the list is edited in the popover | rotation: daily / hourly / every visit, the quotes (`dashboard.quotes`, ≤ 100 × 300 characters) |

`ai_tip` (M8): one short AI insight of the day (`tip_of_day` mode, `get_stats` + `get_overview` only), asked for at most once per logical day and cached in the internal setting `ai.tip_cache`; "another tip" asks again. It is not offered in the widget library until a provider exists; a placed widget without AI shows a "connect" prompt. The Stats page also has a "Недельная сводка ИИ" button (`weekly_review` mode) until the weekly review of M9 takes it over.

The default layout is `level_card` + `streak` (top row), `today_tasks` + `habits_today`, `active_goals` + `upcoming`, `xp_chart`.

### Focus timer widget and the session engine
The widget needs real focus sessions, so M7 ships the engine (`src/features/focus/`): one running session at a time (`focus_sessions` row with `ended_at IS NULL`; start and planned length are timestamps, so a hidden window, sleep or restart cannot make it drift); stop; automatic finish at the planned end (`FocusEffects`, mounted in the shell, even when the dashboard is not open); restore at start-up (a session whose time ran out while the app was closed is finished as completed, never more than its planned minutes). XP (gamification §1.5): `xp.focus_per_5min` per five full minutes + 5 for a session that ran to its end; profile XP only. Events `focus.session_started` / `focus.session_ended` (the latter is logged and re-evaluates the focus achievements). Skill shares, breaks, the overlay, ambient sounds, "strict" mode and the tray timer remain in M9 (`reviews-journal-focus.md`).

## Stats page
Global range selector: 7d / 30d / 90d / year / all / custom (two date inputs; reversed, future or over-long ranges are repaired, not rejected). The choice is remembered (`stats.range`). **Compare** (`stats.compare`, default on) uses the previous period of the same length; it is unavailable for "all". Bucket width follows the range: days up to 100 days, weeks up to 400, months beyond.

Charts (ECharts, themed from the live design tokens by `useChartTheme()` in `src/ui/charts`; no hard-coded colours; animation off):
1. **XP over time**: bars per day/week/month, stacked by source (tasks, habits, goals & milestones, achievements, other, penalties hanging below the axis). Subtitle: total and the change vs the previous period.
2. **Level progression**: cumulative XP with the thresholds of the levels it crosses as guide lines (≤ 12) and a marker per level-up.
3. **Tasks completed**: bars per bucket + the completion-rate line (done ÷ planned; a bucket with nothing planned is a gap).
4. **XP heatmap**: calendar heatmap of XP per day over the 365 days that end with the range; five shades from quartiles of the non-empty days (one huge day does not wash the rest out).
5. **Time by goal / area / skill** (segmented switch, `stats.share_dimension`): a donut of minutes — tracked focus minutes, or the task's estimate (then its duration) when it has none; focus on unfinished tasks and on no task counts too; skills split by weight; "no goal / area / skill" is its own slice; the tail beyond 8 is merged into "other".
6. **Habits consistency**: per-habit completion % (done ÷ scheduled in the range) + a habit × weekday heatmap.
7. **Productivity by hour/weekday**: a 7×24 grid of finished tasks; the weekday is that of the logical date and the hour axis starts at the day-start hour.
8. **Skill radar**: levels of the strongest 3–8 skills (a tree selector, `stats.radar_tree`; locked skills are left out).
9. **Goal progress over time**: % per active goal (≤ 8 lines) from the daily `goal.progress_snapshot` rows DayRollover writes into `activity_log` when it closes a day (after a long absence only the newest closed day gets one), plus today's live value.
10. **Mood & energy** (daily reviews, 1–5): lines for both, faint bars for tasks done, and Pearson's r between mood and tasks done when there are ≥ 5 days with both. Empty until the reviews of M9 exist.

KPI tiles at the top (with the change vs the previous period): XP in period, tasks done, completion rate (change in percentage points), active days, current streak (a state: no change), focus hours, goals completed, achievements unlocked.

A fresh installation shows an empty state instead of ten empty charts; a single chart without data shows its own empty state with a hint.

## Data access
Stats queries live in `src/db/repositories/statsRepo.ts`, as aggregated SQL grouped by `logical_date`; the pure builders in `src/domain/stats/` shape the rows (buckets, quartiles, correlation, CSV). `features/stats/load.ts` runs ~25 statements one after another, one per kind of data however much there is (a test proves it) — about 30–50 ms on two years of demo data, ~110 ms for "all time"; no Web Worker was needed. The query key lives under the `progress` root, so XP, task, habit, goal and achievement events keep it fresh.

Each chart has an **"Экспорт в CSV"** item in its "⋮" menu: the data behind the chart as a table. The save dialog is opened by the Rust command `export_text_file` (the webview never supplies a path). Format: UTF-8 with BOM, CRLF, English column ids, `;` and decimal commas by default (Excel in a Russian locale) or `,` and dots (`stats.csv_delimiter`); text cells starting with `= + - @` get a leading apostrophe.

## Settings
`stats.range`, `stats.compare`, `stats.csv_delimiter`, `stats.share_dimension`, `stats.radar_tree`, `dashboard.layout`, `dashboard.widgets`, `dashboard.quotes` — see `settings.md`. Settings → "Главная и статистика" holds the compare default, the CSV delimiter and "reset the home layout".

## Demo data
`pnpm seed:demo` writes two years of deterministic, realistic data (goals with milestones, two skill trees, six habits, tasks, XP, focus sessions, reviews, day closures, goal snapshots) into a **separate** SQLite file (`demo/lifelikegame-demo.db`, git-ignored) — options `--days`, `--seed`, `--tz`, `--out`, `--force`. The app's own database is never touched; to look at the demo in the app, close it, back up `%APPDATA%\com.lifelikegame.app\lifelikegame.db` and copy the demo file over it (README). The generator (`scripts/lib/demoData.ts`) is also used by the performance and chart tests; `pnpm tsx scripts/profile-stats.ts` times the individual queries.

## Acceptance criteria
- [ ] All charts render correctly in all built-in themes (no hard-coded colors). *(Tokens only, checked in the default theme; the other themes need a human — `qa-checklist.md`.)*
- [x] Charts handle empty data with a neat empty state.
- [x] The dashboard layout persists. Widgets can be added and removed. Reset works.
- [x] The stats page loads in under 500 ms with 2 years of synthetic data (`tests/stats.load.test.ts`; best of five runs on the default range).
