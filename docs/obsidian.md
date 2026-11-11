# Obsidian Integration & Vault Format

## Modes
- **Built-in vault** (default): `%APPDATA%\com.lifelikegame.app\vault\`. It has exactly the same format, so it can be opened in Obsidian later ("Open as vault in Obsidian" button).
- **Obsidian vault**: the user picks their existing vault folder. The app writes **only inside a subfolder** `vault.app_folder` (default `LifeLikeGame/`) and **reads** the rest of the vault (read-only) for search, links, and the graph when `vault.graph_scope = entire_vault`. The app **never modifies** files outside its folder, with one exception: renaming a note inside the app folder updates links to it in other vault files only if the user confirms ("Обновить ссылки в N файлах вне папки приложения?").

The app works without Obsidian installed. Obsidian is never required.

## Folder structure inside the app folder
```
LifeLikeGame/
├─ Goals/            <Goal title>.md            (mirror notes)
├─ Skills/<Tree>/    <Skill name>.md + _<Tree>.md (tree index note)
├─ Tasks/            (only if vault.mirror_tasks)
├─ Achievements/     (only if vault.mirror_achievements)
├─ Journal/          YYYY-MM-DD.md, Weekly/YYYY-Www.md, Monthly/YYYY-MM.md
├─ Notes/            user's free notes (default location for new notes)
├─ Templates/
└─ Attachments/
```
Folder names are localized at creation time (RU names allowed, e.g. `Цели/`, `Навыки/`). They are configurable. Store the chosen names in settings and never rename them silently.

Filenames: sanitize titles for Windows (strip `<>:"/\|?*`, trailing dots/spaces, reserved names like `CON`; max 120 chars). Resolve collisions with ` (2)`.

## Entity mirror note format
Frontmatter is **owned by the app**. The body below the generated section is **owned by the user**.

Frontmatter fields (YAML) for a goal mirror note: `llg_id` (UUID), `llg_type: goal`, `status`, `area`, `progress` (0–100 integer), `target_date`, `skills` (list of wikilinks as strings, e.g. `"[[Ownership]]"` so Obsidian Properties shows links), `tags` (`[llg/goal, area/<area>]`), `updated`.

The body has two zones:
1. A generated zone between markers `<!-- llg:begin -->` and `<!-- llg:end -->`, which holds: the why callout (`> [!quote] Зачем`), milestones as a checklist with status, a progress line, links to the skill tree and skills, and a list of open tasks (top 10) with links if task mirrors are on. It is regenerated on every relevant change.
2. Everything after `<!-- llg:end -->` is the user's free content. It is never touched by the app.

Skill notes follow the same pattern (`llg_type: skill`, `tree`, `level`, `max_level`, `prerequisites` as wikilinks, a generated zone with mastery criteria, resources checklist, and recent activity). The tree index note `_<Tree>.md` lists all skills by tier with links, so **Obsidian's own graph** also shows the tree structure.

## Two-way sync rules
- **App → files:** listeners on domain events regenerate mirror notes (debounced 1 s per entity). Writes are atomic (temp + rename) and only happen when the content changed (compare the hash).
- **Files → app** (file watcher on the app folder, plus the rest of the vault for indexing):
  - Note created/edited/deleted/renamed → update the `notes`, `note_links`, `note_tags`, and FTS index. The indexer runs in a web worker: it parses frontmatter (`yaml`), wikilinks, markdown links, embeds, tags, and headings.
  - **Mirror note edited externally:**
    - The user zone changed → nothing to sync (it's just content).
    - Frontmatter `status` changed (e.g. the user set `status: completed` in Obsidian) → apply it to the entity (supported fields: `status`, `target_date`, `progress` for manual-mode goals). Other app-owned frontmatter edits are overwritten on the next regeneration, and a one-time notice explains which fields are editable.
    - The generated zone was edited → it is overwritten on the next regeneration (documented in the note's header comment).
    - Checkbox toggled inside the generated milestone list → apply it as milestone completion (match by the hidden `^llg-<id>` block id appended to each line).
  - **Mirror note deleted externally** → it does **not** delete the entity. The note is recreated on the next change, and a notice says so. Deleting is done in the app.
  - **Mirror note renamed/moved externally** → it is matched by `llg_id` in the frontmatter, and the entity's `note_path` is updated.
- **Conflicts:** if a note open in the app editor with unsaved changes is modified on disk, show a banner: "Файл изменён снаружи — Загрузить версию с диска / Оставить мою / Показать разницу".
- Ignore files changed by the app itself: keep a short-lived set of `(path, hash)` written by the app and ignore the matching watcher events.
- Ignore `.obsidian/`, `.trash/`, and any folder listed in `vault.ignore` (glob list).

## Daily notes compatibility
`vault.daily_folder` and `vault.daily_format` should match the user's Obsidian Daily Notes / Periodic Notes settings. The onboarding step tries to read `.obsidian/daily-notes.json` to prefill them. The review section is written under a configurable heading (default `## Итоги дня`, setting `reviews.daily_heading`), and the app replaces only that section on re-save: the section runs from its `## ` heading to the next `#` / `##` heading, questions are `### ` sub-headings, so the user's own sections before and after it are never touched. Weekly and monthly reviews are a `## Итоги недели` / `## Итоги месяца` section of `Journal/Weekly/YYYY-Www.md` / `Journal/Monthly/YYYY-MM.md` (created with a `# YYYY-Www` title). If the section was edited outside the app, the review page offers to load those answers.

## Opening in Obsidian
"Open in Obsidian" buttons use `obsidian://open?vault=<name>&file=<path-without-.md>` (URL-encoded) through `tauri-plugin-opener`. The vault name is the vault folder name. If Obsidian is not installed, the URI fails, so catch the failure and offer to open the file in the default editor instead.

## Links between entities and notes
- Typing `[[` in any note can link to an entity's mirror note (autocomplete shows entities).
- When a note links to a mirror note, an `entity_links` row (note ↔ entity) is derived, and the entity page shows "Упоминания в заметках".
- From an entity page, "Создать заметку" creates `Notes/<title>.md` with a link back to the mirror note.

## Graph data
Graph nodes and edges come from the index: `notes` + `note_links` (wikilinks) + entity relations (goal–skill, skill–prerequisite, task–goal, note–entity). With `entire_vault` scope, notes outside the app folder appear as regular note nodes.

## Acceptance criteria
- [x] Choosing an existing Obsidian vault never writes outside the app folder (integration test with a temp vault; snapshot the file tree before and after).
- [x] Mirror notes round-trip: app change → file updated; user-zone edits preserved; frontmatter status edit → entity updated; checkbox toggle → milestone done.
- [x] Rename and move detection via `llg_id`.
- [x] Indexing 5,000 notes takes < 10 s on first scan and is incremental afterwards.
- [ ] Obsidian's own graph view shows goals ↔ skills ↔ notes connected (verified manually).
