# Feature — Skill Trees

## Concept
A **skill tree** is a DAG of skills the user is learning, for example "Rust Backend": Syntax → Ownership → Traits → Async → Tokio → Axum → … Skills gain XP from linked tasks, habits, and focus sessions, and they unlock when their prerequisites reach the required level. Trees are made manually or proposed by the AI.

## Skills page
- Left: a list of trees (icon, name, overall progress %, mastered/total). "New tree" offers three options: empty, from template (seed 5–6 small templates: Programming language, Foreign language, Fitness, Musical instrument, Drawing, Public speaking), or "AI: build a tree for …".
- Main: the **tree canvas** of the selected tree (React Flow).
- Right panel: details of the selected skill.

## Tree canvas (React Flow)
- **Layout:** automatic layered layout with **elkjs** (`layered` algorithm, direction top→bottom by default, with a toggle for left→right). Nodes with `pos_x/pos_y` set (manually dragged) keep their positions. A "Reset layout" button clears overrides.
- **Node design** (custom node component, ~180×64):
  - a circular icon on the left inside a **progress ring** (thin, accent color, fills with level progress);
  - name and "Lv 3/10" with a tiny XP bar underneath;
  - states: `locked` (desaturated, 50% opacity, lock glyph, tooltip with unmet prerequisites), `available` (outlined), `in_progress` (accent ring), `mastered` (filled accent ring plus a soft glow, plus a small check).
- **Edges:** smooth step edges. If the prerequisite is satisfied, the edge is solid in the accent color, otherwise dashed in a muted color. The required level is shown as a small label on the edge ("Lv 3") when > 1.
- Interactions: pan/zoom, minimap (toggle), fit view, drag nodes (stores position), select a node to show its details, double-click to edit. Shift-drag from one node's handle to another creates a prerequisite edge (with cycle check and an error toast). Right-click opens a context menu: add child skill, add prerequisite, edit, delete, open note, "AI: suggest next skills".
- On a skill level-up, the node pulses once the next time it is rendered.
- **Edit mode toggle:** in view mode the nodes are not draggable, which prevents accidental changes.

## Skill detail panel
Name, icon, description, mastery criteria, level/XP (with the curve: "до 4 ур. осталось 37 XP"), prerequisites and dependents (clickable), resources checklist (book/course/video/article with URL; marking one done can grant a small XP if `skills.resource_xp` is on, default 10), linked tasks (open + recent done), linked habits, an XP history mini-chart, the skill's vault note (`Skills/<tree>/<skill>.md`), and "Create task for this skill" (quick-add with `^skill` pre-filled).

## Alternative list view
A toggle in the toolbar switches to a nested list with progress bars (useful for accessibility and big trees).

## Domain functions (`src/domain/skills/`)
`skillLevelFromXp`, `skillState(skill, levels, edges)`, `unmetPrerequisites`, `wouldCreateCycle(edges, from, to)`, `treeProgress`, `nextRecommendedSkills(tree)` (available or in-progress skills whose dependents unlock soonest, used by the dashboard widget and the AI context).

## Acceptance criteria
- [ ] Create, edit, and delete trees, skills, and edges. Cycles are rejected.
- [ ] Auto layout is readable for 60 nodes. Manual positions persist.
- [ ] States update live when XP is earned (completing a linked task updates the ring without a reload).
- [ ] Banked XP behaviour matches gamification §3.
- [ ] Templates create valid trees.
