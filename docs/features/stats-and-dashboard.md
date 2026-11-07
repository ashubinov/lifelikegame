# Feature — Stats & Dashboard

## Dashboard (Home)
A customizable widget grid (react-grid-layout, 12 columns, row height 40 px). There is an "Edit layout" mode with drag/resize handles, a widget library drawer (add/remove), and "Reset to default". Layouts are saved in `settings.dashboard.layout`.

Widgets (each one is a self-contained component with its own small settings popover):
| widget | content |
|---|---|
| `today_tasks` | the next 5–10 tasks for today, checkable |
| `habits_today` | today's habits checklist |
| `level_card` | avatar, level, XP bar, title, XP today/this week |
| `streak` | global streak, best streak, freezes |
| `active_goals` | up to 5 goals with progress rings and pace |
| `skill_focus` | recommended next skills + recent skill level-ups |
| `recent_achievements` | the last 3 unlocked + the closest to unlock (highest progress) |
| `xp_chart` | XP per day for the last 30 days (bars) |
| `activity_heatmap` | year heatmap of active days |
| `quick_note` | textarea → appends to today's daily note |
| `focus_timer` | start/stop focus |
| `ai_tip` | one short AI insight of the day, generated at most once per day, cached, refreshable; hidden if AI is not configured |
| `upcoming` | deadlines and milestones in the next 14 days |
| `quote` | the user's own list of motivational quotes, rotating (no external quotes fetched) |

The default layout is level_card + streak (top row), today_tasks + habits_today, active_goals + upcoming, xp_chart.

## Stats page
Global range selector: 7d / 30d / 90d / year / all / custom. Compare to the previous period (shows deltas, e.g. "+12% vs прошлый период").

Charts (ECharts, themed by tokens through a shared `useEchartsTheme()` hook that builds an ECharts theme object from CSS variables):
1. **XP over time**: bars per day/week, stacked by source (tasks, habits, goals, achievements, penalties as negative).
2. **Level progression**: a line of cumulative XP with level thresholds as horizontal guide lines and level-up markers.
3. **Tasks completed**: per day; completion rate line (done / planned for that day).
4. **Activity heatmap**: calendar heatmap (like GitHub) of XP per day.
5. **Time by goal / area / skill**: a donut or treemap from focus minutes + estimates of completed tasks.
6. **Habits consistency**: per-habit completion %, plus a weekday × habit heatmap.
7. **Productivity by hour/weekday**: a 7×24 heatmap of completions.
8. **Skill radar**: a radar chart of the top 6–8 skills' levels (per tree or across trees).
9. **Goal progress over time**: multi-line of progress % per active goal (sampled daily: store snapshots at day close in `activity_log` as `goal.progress_snapshot`).
10. **Mood & energy** (from daily reviews): a line chart, with optional correlation with tasks done.

KPI tiles at the top: XP in period, tasks done, completion rate, active days, current streak, focus hours, goals completed, achievements unlocked.

## Data access
Stats queries live in `src/db/repositories/statsRepo.ts`, as aggregated SQL grouped by `logical_date`. Heavy ranges are computed in a Web Worker if needed. Each chart has an "Export CSV" item in its menu.

## Acceptance criteria
- [ ] All charts render correctly in all built-in themes (no hard-coded colors).
- [ ] Charts handle empty data with a neat empty state.
- [ ] The dashboard layout persists. Widgets can be added and removed. Reset works.
- [ ] The stats page loads in under 500 ms with 2 years of synthetic data (write a seed script `pnpm seed:demo` that generates realistic demo data into a separate DB for testing).
