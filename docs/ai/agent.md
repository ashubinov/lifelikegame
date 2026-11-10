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

---

## Implementation notes (M8)

Code: the turn engine is `src/services/ai/agent.ts` (an async generator of `AgentEvent`s), the context is `context.ts`, the UI is `src/features/ai/` (`store.ts` holds the live stream, `actions.ts` bridges UI and agent, `entries.ts` the entry points).

**A turn.** The user message is stored first. Then `prepare` builds the system prompt (base prompt + mode instructions + `<user_context>` JSON + `<memory>`), shortens the history if needed, and picks the tools of the mode. The loop asks the router, streams text to the UI, answers tool calls from the database (at most 8 rounds; the 9th request has no tools and must answer in words) and stores every assistant message, tool call and tool result as it happens, so a restart loses nothing. When the answer is final and `propose_*` calls collected operations, they become ONE `pending` proposal linked to the last assistant message. **Stop** cancels the request and keeps the text that had already streamed. After an error the same turn can be run again without repeating the question ("Повторить"); "Ответить заново" withdraws the last answer (and its still-pending proposal) first.

**Long conversations.** The prompt budget is about 24 000 tokens (minus the context, tools and the answer length). The oldest turns are dropped first — never the last user message, never in the middle of a tool round — and a short model call summarises the dropped part into an `<earlier_conversation_summary>` block (cached in memory per conversation; if the call fails the turns are just dropped). Messages left without their tool results (the app was closed mid-turn) are not re-sent.

**Without tools.** When no available provider supports tool calls, the turn switches to JSON mode: the prompt documents the operation shapes (generated from the zod schemas), the read tools the mode needs run up front and are placed in `<data tool="…">` blocks, and the reply must be `{"reply": …, "proposal": […]}`. A reply that is not valid, or whose proposal fails validation, is sent back once with the exact errors; after that the text is shown as it is with a small notice. A model that writes a proposal as JSON into an ordinary message gets the same recovery: if the JSON parses and validates with the proposal schemas it becomes the proposal, otherwise it stays text.

**Context.** `assembleContext` builds the compact JSON of agent.md (name, level, streak, bio only when `ai.share_bio`, today's capacity and planned minutes, up to 10 active goals, 5 trees, 20 of today's tasks). A conversation about a goal / skill tree adds that entity in full. The chat shows the exact JSON, the memory text, the tool names and what is withheld under "Что отправляется в ИИ" (setting `ai.show_context_preview`). Note excerpts and review answers only appear in tool results, fenced as `<notes>…</notes>` / `<reviews>…</reviews>` with a reminder that they are data.

**Empty answers.** A reply with no text and no tool call is never stored. When it ended with `finish_reason: length` (a reasoning model spent the output limit on thinking), the agent repeats the request with 4× the limit, up to 16 384 tokens; otherwise, or if that is still empty, the turn fails with `EmptyAnswerError` and the chat says so, naming the model and what to change. Every failed turn is logged as `ai turn failed` (reasons and provider names only).

**Places.**
- The panel (right side, `Ctrl+J`) shows the open conversation, or a start screen with four guided flows and a message box; when the person is on a goal page (or the skills page) the start screen offers to talk about it and the conversation gets that context. The conversation left open comes back after a restart (`ai.active_conversation`). "Открыть на всю страницу" opens `/ai`: history (rename, archive, delete) on the left, the chat on the right.
- Entry points (all open the panel and send an opening message prepared in the UI language): Goals "Новая цель с ИИ" and the goal's pace "Перепланировать" / AI tab; Skills "ИИ: построить дерево" (new-tree dialog and the goal AI tab) and "ИИ: подсказать следующие навыки" (node menu); Achievements "ИИ: предложить достижения"; Today "ИИ: спланировать день"; a task's "Разбить с ИИ" (rollover hint and task detail); Habits "ИИ: подобрать привычки"; Stats "Недельная сводка ИИ"; the command palette; the onboarding wizard. "New goal" and "build a tree" first ask one question ("Чего ты хочешь достичь?") so the interview starts from the person's own words.
- Memory (`ai_memory`): edited in Settings → AI, changed by the agent only through an applied `memory_update` proposal; reverting that proposal removes exactly the facts it added and restores the ones it removed.
