# Feature — Goals & Milestones

## Goals page
- View toggles: **List** (grouped by area or status), **Board** (columns by status: Active / Paused / Completed), and **Timeline** (horizontal bars from start_date to target_date, with milestones as diamonds, a today line, and zoom by month or quarter).
- A goal card shows: icon and color, title, area chip, progress ring with %, target date with "N дней осталось" (warning when progress is behind the time elapsed, see below), next milestone, today's/this week's task count, and linked skill icons.
- Filters: area, status, priority, has deadline, source (user/AI). Sort: manual, deadline, progress, priority.
- Buttons: "New goal" (manual form) and "New goal with AI" (opens the AI goal interview, see `docs/ai/agent.md`).

## Goal detail page
Tabs or sections:
1. **Overview**: title, why (editable callout, highlighted), description, area, priority, size, dates, progress (mode selector), and a pace indicator.
2. **Milestones**: an ordered checklist with due dates. Drag to reorder. Each milestone shows its own tasks count and progress.
3. **Tasks**: all tasks of the goal grouped by milestone (plus "Without milestone"). Quick-add pre-fills `@goal`.
4. **Skills**: linked skill trees and skills with levels. Link or unlink.
5. **Habits** linked to this goal.
6. **Notes**: the mirror note (`Goals/<title>.md`) plus linked notes, and backlinks.
7. **Stats**: XP earned for this goal over time, tasks done per week, and a metric chart (metric mode).
8. **AI**: "Analyse this goal" (progress, pace, risks, next steps) → chat in the right panel with goal context. The result may contain a proposal.

## Progress modes (`src/domain/goals/progress.ts`)
- `tasks`: `Σ weight(done tasks) / Σ weight(all non-cancelled tasks)`, where weight = base XP by difficulty (so a hard task counts more than a trivial one). Subtasks count through their parents only.
- `milestones`: done milestones / total milestones.
- `metric`: `(current − start) / (target − start)`, clamped to 0..1. It supports decreasing targets (e.g. weight loss) when target < start.
- `manual`: a slider.
- Sub-goals: the parent goal's progress can optionally (`goal.include_subgoals`) average its children's progress weighted by size.

## Pace indicator
`expected = elapsed / total duration` (start → target date). Compare it to progress:
- progress ≥ expected − 5%: "В графике" (success)
- within 15%: "Немного отстаёт" (warning)
- worse: "Отстаёт" (danger), with an "Ask AI to replan" button.

## Completing a goal
Completion happens when the user marks it done. It is suggested when progress reaches 100%. The goal gets `status = completed` and `completed_at`, XP is granted (gamification §1.4), achievements are evaluated, and a short "goal completed" overlay is shown (calmer than level-up; it shows the time taken, tasks done, and XP earned). The user is prompted to write a short retrospective, which is saved to the goal note.

## Areas
Seeded areas (editable, deletable, reorderable): Здоровье, Карьера, Обучение, Финансы, Отношения, Разум/Хобби. Each has a color and an icon. Stats can group by area.

## Acceptance criteria
- [x] CRUD for goals, sub-goals, and milestones, with drag reordering.
- [x] All 4 progress modes, unit-tested, including a decreasing metric.
- [x] The pace indicator is correct around boundaries.
- [ ] Every goal has a vault mirror note (when the vault is enabled), updated on change (see `docs/obsidian.md`). *Arrives with the vault in M6.*
- [x] Timeline view renders 50 goals smoothly. *The layout of 50 goals is computed in well under 200 ms (unit test); how smooth it looks on screen is on the manual checklist.*

## Implementation notes (M2)

What M2 ships and where it differs from the sketch above. Decisions with reasons are in `docs/decisions.md`.

- **Screens.** `/goals` (list · board · timeline, filters, sort, "New goal", "Life areas") and `/goals/<id>` (the goal page). The page remembers its view, grouping, sort and timeline zoom as the settings `goals.view`, `goals.group_by`, `goals.sort`, `goals.timeline_zoom`; `goals.suggest_completion` turns the "100% — complete it?" hint off. All five are under Settings → Goals.
- **Goal page tabs.** Overview, Milestones, Tasks and Stats are real. **Skills, Habits and Notes** are real tabs too (M3, M4, M6). **AI** (M8) offers four ready-made questions — review the goal, replan it, build a skill tree for it, suggest achievements for it — and lists the conversations held about this goal; each one opens the AI panel with the goal as the conversation context. "New goal with AI" asks what the person wants and starts the goal interview; "Replan with AI" (shown when the goal is behind) starts the analyst in replan mode.
- **List.** Grouped by area (the areas' own order, "no area" last, open goals before finished ones) or by status. Sub-goals nest under their parent and are not repeated in their own area's group. A goal whose parent is filtered out becomes a top-level row, so a filter never hides what it matches. Drag the grip to reorder among siblings (manual sort, area grouping).
- **Board.** Active / Paused / Completed columns over the same filtered goals; no drag between columns (the card menu changes the status).
- **Timeline.** Bars run from `start_date` (the creation date if there is none) to `target_date`; the filled part is the progress. Milestones with a due date are diamonds, a vertical line marks today, zoom is month or quarter. Goals without a deadline are listed under the chart. The geometry is a pure function (`domain/goals/timeline.ts`).
- **Filters.** Area (or "no area"), status (current / any / one status), priority, has a deadline, source, name search. "Current" hides abandoned and archived goals.
- **Progress** (`domain/goals/progress.ts`). A task's weight is the **base XP of its difficulty** (`xp.difficulty_base`, never below 1); `xp_override` does not change progress. Cancelled and deleted tasks do not count; subtasks count through their parent. A **completed goal is 100%**. With `include_subgoals` (new column `goals.include_subgoals`, migration 0002) the goal's progress is the average of its sub-goals weighted by size (small 1, medium 1.5, large 2, epic 3), plus its own progress when it has any data of its own; abandoned and archived sub-goals are ignored.
- **Pace.** Only for **active** goals with a deadline. The start is `start_date`, or the day the goal was created. Both limits (−5 %, −15 %) are inclusive. After the deadline the expected progress is 100 %.
- **Metric mode.** Set the unit, start and target on the Overview tab; "Log" records a `goal_metric_logs` row and makes it the current value. Deleting the latest entry falls back to the previous value (or the start). All of it is undoable.
- **Completing a goal** (`completeGoal`): status → completed, `completed_at`, goal XP (100 / 250 / 500 / 1000 by size, `xp.goal_completion`), the `goal.completed` event, then the overlay (days taken counted inclusively, tasks done, XP) with an optional retrospective. With `appearance.celebration = off` a toast is shown instead. Until the mirror notes exist (M6) the retrospective is saved into the goal's **description** under a `## Ретроспектива` heading. Re-opening takes the XP back; completing again awards it afresh.
- **Suggesting completion.** The goal page shows a banner at 100 %, and finishing a task or milestone that brings an open goal (or a parent that averages its sub-goals) to 100 % shows a toast with a "Complete" button. Nothing is ever completed automatically.
- **Milestones.** A checklist with drag reordering, a due date, a tasks counter (`done/total`) and the XP it will give (`50 × size factor`, or its own `xp_reward`). Completing writes a `milestone` XP event, un-checking reverts it. Deleting a milestone keeps its tasks (they keep the goal and lose the milestone).
- **Deleting a goal** is soft: its sub-goals move up to its parent, its tasks lose the goal/milestone link (they become ordinary tasks and may appear in Inbox), and the XP already earned stays. Undo restores all of it.
- **Task ↔ goal.** `@goal` in quick-add autocompletes real, open goals (a title with spaces is written with hyphens: `@Выучить-английский`; an unknown `@word` stays in the title). The goal page's bar pins new tasks to the goal. The task detail sheet has a Goal and a Milestone select, task rows show the goal as a chip, and "All tasks" can filter by goal. Invariant 2 (a task's milestone belongs to its goal) is enforced by the task service.
- **Areas.** Six seeded areas (Здоровье, Карьера, Обучение, Финансы, Отношения, Разум/Хобби) with colours and icons. "Life areas" lets you rename, recolour, change the icon, reorder (up/down buttons), add and delete them. Deleting an area keeps its goals (they simply have no area); undo restores it.
