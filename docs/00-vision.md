# 00 — Product Vision

## One-liner
**LifeLikeGame turns your life into a calm, well-designed RPG.** You set goals, plan your day, and log habits and notes. Every finished action shows up as visible progress: XP, levels, skill trees, achievements, and charts. An AI coach helps you turn vague ambitions into concrete plans.

## Core principles
1. **Local-first & private.** All data lives on the user's PC (SQLite plus Markdown files). Nothing leaves the machine except AI requests to providers the user configured themself, and the app shows exactly what is sent.
2. **Fast capture, low friction.** Adding a task takes one hotkey and one line of text. The app must never feel like a chore.
3. **Progress you can see.** Every action feeds visible progress: XP bar, skill rings, goal percentage, heatmap, achievements.
4. **Calm gamification.** Rewards feel premium and adult. No cartoon mascots, no screaming popups.
5. **The user is in control.** The AI proposes and the user decides. Everything is customizable, and every rule (XP values, penalties, curve) is a setting.
6. **Open data.** Notes are plain `.md` files, Obsidian-compatible. Full export/import is always available.

## Main screens (left sidebar order, user-reorderable)
1. **Dashboard / Home**: customizable widget grid (today's tasks, XP and level, streak, habit checklist, active goals, skill highlights, recent achievements, mini charts, quick note, AI tip of the day).
2. **Today**: the daily planner. Tasks scheduled for today, overdue items, habits due today, a quick-add bar, focus timer, and a daily progress ring.
3. **Goals**: list and board of goals → goal detail (milestones, tasks, progress, linked skills/notes, AI "analyse this goal").
4. **Habits**: habit list with streaks, a weekly check grid, and a per-habit heatmap.
5. **Calendar**: week and month views with drag-and-drop scheduling of tasks, plus deadlines and milestones.
6. **Skills**: skill trees as interactive graphs, with skill detail (level, XP, linked tasks, resources, notes).
7. **Achievements**: gallery (unlocked, locked with progress, hidden "???"), filters, and an achievement editor.
8. **Notes**: file tree, Markdown editor with wikilinks, backlinks panel.
9. **Graph**: Obsidian-style force graph of notes plus entities (goals, skills, tasks optional).
10. **Stats**: charts (XP over time, tasks per day, completion rate, habit consistency, time per goal/skill, activity heatmap, level history).
11. **Reviews / Journal**: daily evening review, weekly and monthly reviews with an AI summary, daily notes.
12. **AI Agent**: a chat that can open as a full page or as a right-side panel (`Ctrl+J`) from any screen.
13. **Profile**: avatar, frame, title, level, total stats, showcase of pinned achievements.
14. **Settings**: everything (appearance, gamification rules, AI providers, vault/Obsidian, notifications, hotkeys, data/backup).

A global **command palette** (`Ctrl+K`) searches and runs actions: create a task, jump to a goal, open a note, start focus, ask the AI.

## Key user flows
1. **First run / onboarding** (≤ 2 minutes, skippable): choose a name and avatar → choose a theme and accent → optionally pick an Obsidian vault folder → optionally add an AI key (with links to the free providers) → optionally "Tell me your goals" to the AI → land on Today.
2. **Morning planning:** open Today → see overdue and today's items → drag in tasks from the backlog, or press "AI: plan my day", which proposes a realistic list based on capacity → start working.
3. **Doing:** check off a task → XP flies to the bar (a subtle animation) → skill rings update → an achievement toast appears if one unlocks → a level-up shows a short elegant overlay.
4. **New ambition:** "I want to learn Rust and get a job as a backend dev" → the AI runs a goal interview (why, deadline, current level, hours per week) → proposes a goal with milestones, first-week tasks, a "Rust Backend" skill tree, habits, and achievements → the user edits and applies → everything appears, linked together, and mirrored as notes in the vault.
5. **Evening review:** a reminder fires → a short form (wins, blockers, mood/energy 1–5, tomorrow's top 3) → XP for reviewing → it is saved as a daily note.
6. **Weekly review:** stats for the week plus an AI summary (what moved, what stalled, suggestions) → the user accepts the suggested adjustments as a proposal.

## Non-goals (v1)
- No cloud sync, no multi-device, no accounts on a server. A single local profile only.
- No social features or leaderboards.
- No mobile app.
- No team or shared projects.
- No paid AI provider is required (paid keys still work, because any OpenAI-compatible endpoint is supported).

## Success criteria
- The user opens the app every day because it is pleasant and fast, not because it nags.
- Creating a full goal plan with the AI takes under 5 minutes.
- The app runs fully offline (everything except AI features).
