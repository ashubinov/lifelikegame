# AI — Agent (Coach) Overview

## What the agent does
The agent is a **goal-achievement coach** that can read the user's data and **propose changes**. Main capabilities:
1. **Goal interview & decomposition**: turn a vague ambition into a SMART goal with milestones, first tasks, habits, a skill tree, and achievements.
2. **Skill tree generation**: "Хочу выучить Rust / японский / рисование" → a structured tree with prerequisites, mastery criteria, and resources.
3. **Achievement design**: custom achievements tied to the user's goals and skills, expressed in the DSL.
4. **Daily planning**: "Спланируй мне день" → picks and orders tasks for today within capacity, considering deadlines, priorities, goal pace, and energy (from recent reviews).
5. **Goal analysis**: pace, risks, stalled tasks, and suggested replanning.
6. **Task breakdown**: split a big or often-rolled-over task into subtasks.
7. **Weekly/monthly review summaries** (see reviews doc).
8. **Free chat** about productivity and learning, grounded in the user's data.
9. **Tip of the day** widget (one short, data-grounded insight).

## Where it appears
- **AI panel** (right side, `Ctrl+J`), available everywhere. It is **context-aware**: if opened from a goal page, the conversation's `context_type = goal`, and the goal's details are included automatically. A context chip at the top of the panel ("Контекст: Цель «Rust Backend»") can be removed.
- **AI page**: full-screen chat with a conversation list (history, rename, archive, delete).
- **Entry-point buttons** across the app: "New goal with AI", "AI: build a tree", "AI: suggest achievements", "AI: plan my day", "AI: break down", "Analyse this goal", "Weekly AI summary".
- Each entry point starts a conversation with a specific **mode** (see prompts.md) and an initial user message prepared by the app.

## Conversation UX
- Streaming responses rendered as Markdown.
- Tool activity is shown as compact, collapsible lines ("Смотрю твои цели…", "Читаю статистику за 30 дней…").
- **Proposal card**: when the agent proposes changes, a card is rendered inline (see tools-and-proposals.md). It contains a structured diff with checkboxes, inline editing, and the buttons **Применить выбранное**, **Изменить запросом**, and **Отклонить**.
- Quick-reply chips for interview questions (the agent can return suggested answers: "3–5 часов в неделю", "Новичок", …).
- Stop button (abort the stream), regenerate, copy, and "Use another provider" (pick one manually for this message).
- A footer shows the provider/model used for each assistant message (small, muted).
- When `ai.show_context_preview` is on, an expandable "Что отправляется в ИИ" shows the exact context JSON before or after sending.

## Goal interview flow (mode `goal_interview`)
1. The user writes an ambition in free form.
2. The agent asks **at most 5 short questions in one or two turns**, offering quick-reply chips:
   - Why does this matter? (stored as `goal.why`)
   - Deadline or time horizon?
   - Current level/experience?
   - Time available per week and on which days?
   - What does success look like (measurable)? Any constraints?
3. The agent calls read tools to check existing goals, skills, and capacity, so it avoids duplicates and overload.
4. It produces **one proposal** containing:
   - the goal (title, why, description, area, size, target_date, progress_mode, metric if applicable);
   - 3–7 milestones with dates spread realistically;
   - the first 1–2 weeks of concrete tasks (each ≤ 2 h, with difficulty, estimate, scheduled dates within the stated weekly hours, linked to milestones and skills);
   - 1–3 habits, if relevant;
   - a skill tree (new, or extending an existing tree), 6–20 skills with prerequisites, mastery criteria, and 1–3 resources per key skill;
   - 3–8 achievements tied to this goal (DSL), across rarities, including at least one hidden one.
5. The user edits or applies it, and the agent then offers: "Добавить задачи на следующую неделю, когда эти закончатся?"

The agent must keep **later tasks unspecified**. It plans 1–2 weeks ahead and regenerates them later (in the weekly review or on demand). This avoids hundreds of stale tasks.

## Memory
- `ai_memory.content`: plain text facts about the user (e.g. "Работает до 18:00", "Учит Rust для смены работы", "Лучше всего работает утром"). It is user-editable in Settings → AI → Memory.
- The agent can propose memory updates through the tool `propose_memory_update`. These are shown in the proposal card like other changes. It never writes silently.

## Grounding & honesty rules (put in the system prompt)
- Use the read tools for facts about the user's data. Never invent stats.
- Plans must respect capacity (`tasks.daily_capacity_minutes`, the user's stated weekly hours).
- Prefer small, concrete, verifiable tasks (start with a verb, ≤ 2 h).
- Speak in the user's language (Russian by default), be concise, and don't use motivational fluff.
- For health or finance goals: general guidance only, with a suggestion to consult professionals for medical or financial decisions.

## Context assembly (`src/services/ai/context.ts`)
Base context included with every request (compact JSON, ≤ ~2,500 tokens):
- profile summary: name, level, streak, bio (if allowed), memory;
- today: date, weekday, logical day, capacity, planned minutes;
- active goals: id, title, progress, pace, target date, next milestone (top 10);
- skill trees: names and progress (top 5);
- today's task titles (top 20).
Mode-specific extras are pulled through **tools on demand** rather than stuffed into the prompt.

## Acceptance criteria
- [ ] The goal interview produces a valid, applicable proposal with Gemini and with at least one open model (Groq), in Russian.
- [ ] The agent never writes data without the user applying a proposal.
- [ ] The context preview shows exactly what is sent. Notes content is excluded unless allowed.
- [ ] Conversations persist and can be continued after restart.
