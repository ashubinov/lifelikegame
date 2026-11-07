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
- [ ] CRUD for goals, sub-goals, and milestones, with drag reordering.
- [ ] All 4 progress modes, unit-tested, including a decreasing metric.
- [ ] The pace indicator is correct around boundaries.
- [ ] Every goal has a vault mirror note (when the vault is enabled), updated on change (see `docs/obsidian.md`).
- [ ] Timeline view renders 50 goals smoothly.
