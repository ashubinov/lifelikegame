# Feature — Notes & Graph

File format, vault location, and Obsidian sync rules are in `docs/obsidian.md`. This doc covers the UI.

## Notes page layout
```
┌ File tree (240px) ┬ Editor (tabs for open notes) ───────────────┬ Right: Backlinks / Outline / Linked entities ┐
│ search box        │ title (= filename, rename renames file +     │ Backlinks (linked + unlinked mentions)      │
│ folders/notes     │ updates links)                               │ Outline (headings)                          │
│ sort/new/folder   │ CodeMirror 6 editor                          │ Linked goals/tasks/skills (entity_links)    │
│                   │ mode toggle: Live preview / Source / Reading │ Local graph (depth 1–2 mini graph)          │
└───────────────────┴──────────────────────────────────────────────┴─────────────────────────────────────────────┘
```

## Editor (CodeMirror 6)
- Extensions: `@codemirror/lang-markdown` (GFM), a custom **live-preview** extension (hides markup on lines that are not active: headings, bold/italic, links, checkboxes rendered as widgets, wikilinks as styled links), syntax highlighting for code blocks (`@codemirror/language-data`), search, history, and vim mode optional (`@replit/codemirror-vim`, setting).
- **Wikilinks**: `[[` opens autocomplete across note titles, aliases (frontmatter `aliases`), and entities (goals, skills, tasks shown with a type icon). Picking an entity inserts a link to its mirror note. `[[Note#Heading]]` and `[[Note|alias]]` are supported. Ctrl+click follows the link. Following a link to a missing note creates it.
- Tags `#tag` and nested `#area/health` get autocomplete.
- Checkboxes `- [ ]` are clickable in preview. Optional: "Convert line to task" (Ctrl+Shift+T) creates a real task, replaces the line with a link to it, and keeps a `- [ ]` that mirrors the task status.
- Paste or drag an image → saved to `<vault>/<app folder>/Attachments/` and an embed `![[image.png]]` is inserted, rendered inline.
- Frontmatter is shown as a compact, editable property table (like Obsidian Properties).
- Autosave with 500 ms debounce. Writes are atomic (write to a temp file, then rename).
- Reading mode uses `react-markdown` + `remark-gfm` + a custom wikilink remark plugin + `rehype-highlight`.

## Special notes
- **Daily notes**: `Journal/YYYY-MM-DD.md` (the folder and date format are configurable, to match the Obsidian Daily Notes plugin). Ctrl+D opens today's note, creating it from the template if needed. The template can include `{{date}}`, `{{tasks_today}}` (rendered list snapshot), and `{{habits_today}}`.
- **Entity mirror notes**: `Goals/`, `Skills/<Tree>/`, and optional `Tasks/` (off by default, which avoids file spam). See `docs/obsidian.md`.
- **Templates**: a `Templates/` folder. "New note from template" is available.

## Search
Full-text search uses **SQLite FTS5**: a virtual table `notes_fts(path, title, body)` updated by the indexer. It is reachable from the notes search box and from the command palette. Results show highlighted snippets.

## Graph page (sigma.js + graphology)
- **Nodes:** notes (circle), goals (diamond-ish: a circle with a ring), skills (hexagon icon or a different color), tasks (small, off by default), tags (optional, off by default). Node size scales with link count (degree), clamped.
- **Edges:** wikilinks between notes. Entity relations: goal → its skills, skill → prerequisite skill, task → goal, note ↔ entity (entity_links / mirror notes).
- **Layout:** one continuous force simulation (d3-force) in a web worker: nodes repel, links pull, a weak gravity keeps everything together. It cools down by itself and warms up again when the user drags a node, moves a force slider or changes a filter. "Animate" toggle (off, or with reduced motion: the layout is computed at once and shown finished). Settings sliders: repulsion, gravity, link distance, node size, label threshold (labels appear on zoom); the force sliders act while they are being dragged.
- **Colors:** by type (tokens `--graph-node-*`) or by **groups** (user-defined queries such as `path:Journal`, `tag:#rust`, `type:goal` → color, like Obsidian groups).
- **Filters:** search box (dims non-matching nodes), toggles (show orphans, show tasks, show tags, show attachments, show only the app folder vs the **entire Obsidian vault**), and a date range ("notes modified in…").
- **Interactions:** hover highlights the node and its neighbors and dims the rest. Click opens a preview popover. Double-click (or Enter) opens the note or entity. Dragging a node pulls its neighbours along; after the drop the layout relaxes (nothing is pinned). A "Fit" button brings the whole graph back into view. A "Local graph" mode centers on the current note with depth 1–3.
- **Performance:** 2,000 nodes / 6,000 edges at 60 fps on a mid-range GPU. Graph data is built from the `notes`, `note_links`, and entity tables in one repository call.

## Implementation notes (M6)
- Code: `src/domain/notes/*` (pure: parse, links, mirror, graph, daily, tree), `src/features/notes/*` (index, service, mirror service, editor session, UI), `src/services/vault/*` (file-system contract + in-memory twin), `src-tauri/src/vault*.rs`.
- Graph uses sigma.js 3; node types differ by colour and ring (goals), not by shape.
- Graph layout: `src/features/notes/graph/simulation.ts` (d3-force behind a small message protocol, no DOM, unit-tested), `simulation.worker.ts`, `simulationClient.ts` (worker, or the same host inline when workers are unavailable). Forces: many-body repulsion (limited reach), link distance, `forceX`/`forceY` gravity, collision. The worker posts positions about 60 times a second as a transferable `Float32Array`; the canvas applies the newest reply once per frame. Changed data is applied in place: nodes that stay keep their position, new ones start beside a placed neighbour (`seedPositions`), so a filter never rebuilds the picture.
- Graph view: the canvas owns sigma's bounding box (the "frame"). It follows the first layout smoothly and glides onto the graph when the layout comes to rest; afterwards it only moves on "Fit", on a new local-graph centre, or while the user has not zoomed, panned or dragged yet.
- Graph highlight is a transition, not a switch: on hover, search and selection the other nodes, their labels and edges fade out (and back in) over 160 ms; with reduced or no motion (`appearance.motion`) the change is instant.
- Graph colours: nodes dimmed by hover or search fade into the surface colour (not into a border colour); the hovered node and its edges take `--accent`; the node whose preview is open gets an accent ring; search matches are drawn slightly larger. A new colour group starts with the next of six tints. The palette is computed from the appearance settings (not read back from the DOM), so it is right on the first frame after a theme change.
- Graph labels are drawn under the node and fade in over the label threshold; a hovered node gets an accent ring and its label in theme colours (no label box). A press on a node becomes a drag after 4 px, the node keeps its grab offset, and the click that ends a drag is ignored.
- Not implemented: Convert line to task, one-click linking of unlinked mentions, task/achievement mirrors. See `docs/decisions.md`.

## Acceptance criteria
- [x] Creating, renaming (with link updates across all notes), moving, and deleting notes works and is reflected in the file system.
- [x] Wikilink autocomplete across notes and entities. Backlinks are correct after renames.
- [x] External edits (Obsidian open at the same time) appear in the app within 1 s without losing unsaved local edits (conflict prompt).
- [x] FTS search returns results in under 100 ms for 5,000 notes.
- [ ] The graph meets the performance target, and filters and groups work.
