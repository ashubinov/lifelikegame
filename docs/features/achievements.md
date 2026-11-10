# Feature — Achievements

## Gallery page
- A grid of achievement cards (icon in rarity ring, title, description, rarity label, unlock date or progress bar "37/100").
- Tabs: All / Unlocked / In progress / Locked. Filters: category, rarity, source (built-in / mine / AI), linked goal or skill.
- Hidden achievements show as "???" with "Скрытое достижение" until unlocked. Their progress is not shown.
- Header stats: unlocked N/M, completion %, rarest unlocked.
- Cards can be **pinned to the profile showcase** (max 6).
- "New achievement" opens the editor. "AI: suggest achievements" (for all goals, or for a selected goal or tree) returns a proposal.

## Achievement DSL (criteria JSON, validated with zod in `src/domain/achievements/dsl.ts`)
The AI may **only** create achievements that use this DSL. Unknown types are rejected.

Criteria node types:
| type | fields | meaning |
|---|---|---|
| `metric` | `metric`, `gte`, `filter?`, `window?` | an aggregate metric reaches a threshold |
| `streak` | `scope: 'global' \| 'any_habit' \| {habitId}`, `gte` | current or best streak ≥ N (`which: 'current' \| 'best'`, default best); `any_habit` = the streak of the best single habit |
| `level` | `gte` | profile level |
| `skill_level` | `skillId`, `gte` | a skill reaches a level |
| `skill_mastered` | `skillId` \| `treeId` + `count?` | mastered one skill / N skills in a tree / all skills in a tree (`count: 'all'`) |
| `goal_completed` | `goalId?`, `filter?` (area, size) | a specific goal, or any matching goal |
| `milestone_completed` | `milestoneId` | |
| `all` | `of: Criteria[]` | AND |
| `any` | `of: Criteria[]` | OR |
| `manual` | — | the user clicks "Mark achieved" (for real-life events the app can't detect) |

`metric` names (registry in `src/domain/achievements/metrics.ts`, each with a pure calculator over repositories/activity):
`tasks_completed`, `tasks_completed_on_time`, `tasks_completed_hard_plus`, `habit_logs_done`, `focus_minutes`, `focus_sessions_completed`, `notes_created`, `note_words_written`, `reviews_done` (filter type), `goals_completed`, `milestones_completed`, `xp_total`, `xp_in_window`, `active_days`, `perfect_days` (all planned tasks for the day done, ≥3 tasks), `early_tasks` (completed before 09:00), `late_tasks` (after 23:00), `skills_leveled`, `ai_proposals_applied`, plus three derived ones added in M5: `skills_mastered`, `trees_completed` (every skill of a tree mastered) and `comebacks`.

Metric semantics (M5): tasks are top-level, live, finished tasks; `perfect_days` counts logical days with ≥ 3 top-level tasks planned for them, none cancelled, all done; `early_tasks` = finished from the day start until 09:00, `late_tasks` = from 23:00 until the day start (local time); `skills_leveled` is the sum of the skills' effective levels; `comebacks` counts runs of ≥ 3 active days that follow a broken run of ≥ 7. Validation: a filter must be one the metric accepts, a window only goes on metrics that allow one, `xp_in_window` requires one, `manual` is only valid as the whole criteria, and rules are limited to 4 nesting levels and 30 nodes.

`filter` (optional, depends on metric): `goalId`, `skillId`, `treeId`, `areaId`, `tag`, `difficulty`, `habitId`.
`window` (optional): `{ days: N }` (rolling) or `{ period: 'day'|'week'|'month' }` (current calendar period), for example "50 tasks in one week".

Progress for the bar: for `metric`/`streak`/`level`/`skill_level`, `progress = current / gte`. For `all`, it is the average of the children. For `any`, it is the maximum of the children. For `manual`, there is no bar.

## Evaluation engine
- Two halves: the pure `collectRequirements` + `evaluate` (`src/domain/achievements/evaluate.ts`) and the data layer `measureRequirements` (`src/features/achievements/measure.ts`), which builds an activity snapshot lazily, one section at a time. `src/services/achievements.ts` is the engine.
- `src/services/achievements.ts` subscribes to domain events. Each metric declares which event types can change it (e.g. `tasks_completed` ← `task.completed`, `task.uncompleted`). On an event, it re-evaluates only the achievements whose criteria reference affected metrics. Debounce by 300 ms.
- Unlocking is **permanent**. Unchecking a task does not re-lock an achievement, but its XP reward stays as is.
- On unlock (one transaction): set `unlocked_at`, grant the XP reward (an `xp_events` row with reason `achievement`; built-ins pay `xp.achievement_by_rarity`, user and AI ones their own `xp_reward`) and unlock the reward cosmetic; after the commit emit `xp.gained` / `level.up` and `achievement.unlocked`, and show the toast. Unlocks within 500 ms share one toast.
- On startup, run a full evaluation pass once (to catch rules created while data already existed). Achievements unlocked this way are toasted in a single grouped toast ("Получено 3 достижения").

## Built-in achievements (41, written at start-up from `builtin.ts`; i18n keys `ach.<key>.title/description`, ids `ach_<key>`)
All the examples below are implemented; M5 adds `marathon_week` (50 tasks in one week), `habits_100/500`, `first_milestone`, `milestones_10`, `goals_5`, `xp_1000/10000` and `active_days_30`. `early_bird`, `night_owl` and `comeback` are hidden. Rewards: `streak_30` → frame `frame.rare`, `streak_100` → title `title.unstoppable`, `goal_epic` → frame `frame.legendary`, `tree_complete` → title `title.polymath`.
| key | criteria | rarity |
|---|---|---|
| first_task | tasks_completed ≥ 1 | common |
| tasks_10 / 100 / 500 / 1000 | tasks_completed ≥ N | common / uncommon / rare / epic |
| hard_worker | tasks_completed_hard_plus ≥ 50 | rare |
| on_time_50 | tasks_completed_on_time ≥ 50 | uncommon |
| perfect_day | perfect_days ≥ 1 | common |
| perfect_week | perfect_days ≥ 7 in window {period:'week'} | rare |
| streak_7 / 30 / 100 / 365 | streak global best ≥ N | uncommon / rare / epic / legendary |
| habit_first | habit_logs_done ≥ 1 | common |
| habit_master | any habit streak ≥ 66 | epic |
| early_bird | early_tasks ≥ 20 | uncommon (hidden) |
| night_owl | late_tasks ≥ 20 | uncommon (hidden) |
| first_goal | goals_completed ≥ 1 | uncommon |
| goal_epic | goal_completed filter size=epic | legendary |
| level_5 / 10 / 25 / 50 | level ≥ N | common / uncommon / epic / legendary |
| first_skill_level | skills_leveled ≥ 1 | common |
| skill_master | any skill mastered | rare |
| tree_complete | all skills in any tree mastered | legendary |
| writer_10 | notes_created ≥ 10 | common |
| writer_10k_words | note_words_written ≥ 10000 | rare |
| deep_focus | focus_minutes ≥ 600 | uncommon |
| reflective | reviews_done (weekly) ≥ 4 | uncommon |
| ai_partner | ai_proposals_applied ≥ 5 | common |
| comeback | streak ≥ 3 after a broken streak of ≥ 7 (implement as a special metric `comebacks`) | rare (hidden) |

## Editor (user-made achievements)
A form with: title, description, icon picker, rarity, category, XP reward, hidden flag, linked goal/skill, and a **criteria builder**. The builder is a visual rule editor: pick a type, then fill fields with dropdowns that list the user's goals, skills, and habits. Nested AND/OR groups are supported. The editor previews the current progress live.

## Implementation notes (M5)
- Gallery logic is pure (`domain/achievements/gallery.ts`): tabs (a locked achievement with progress > 0 that is not hidden is "in progress"), filters, sorting (unlocked newest first, then by progress, then by rarity) and the header stats.
- The editor's criteria builder (`features/achievements/components/CriteriaBuilder.tsx`) lists the user's own goals, skills, trees, habits and milestones, nests AND/OR groups up to the DSL limit, and shows a live preview of the current progress; saving is disabled while a pick is empty.
- "AI: suggest achievements" (M8) starts the achievement designer for all goals, or for one goal / tree from its AI tab; an applied proposal creates `source = 'ai'` achievements. Built-ins cannot be edited or deleted; user achievements are soft-deleted (undoable) and leave the showcase when deleted.
- Event names reserved for later milestones: `review.saved` (M9). `focus.session_ended` (M7), `note.created` / `note.saved` (M6) and `ai.proposal_applied` (M8) are emitted now.

## Acceptance criteria
- [ ] The DSL zod schema rejects invalid criteria. 100% unit-test coverage of the evaluator for every node type.
- [ ] Event-driven evaluation only touches the relevant achievements (test with a spy).
- [ ] All built-ins are seeded, localized in RU and EN, and unlock correctly in an integration test that simulates usage.
- [ ] Hidden achievements stay hidden until unlocked.
