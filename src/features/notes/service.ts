/**
 * Note operations (docs/features/notes-and-graph.md): create, save, rename (with link updates),
 * move, delete, daily notes, templates, attachments, search and the data the side panels need.
 * Every write goes through the vault index so the files and the index never disagree.
 */
import type { Repositories } from '@/db/instance';
import type { BacklinkRow, NoteRecord, SearchHit } from '@/db/repositories/notesRepo';
import { dailyNotePath, renderTemplate } from '@/domain/notes/daily';
import { hashText } from '@/domain/notes/hash';
import { parseLinks, parseHeadings, type Heading } from '@/domain/notes/parse';
import { retargetLinks, shortestLinkTarget, type ResolverNote } from '@/domain/notes/links';
import { readAliases } from '@/domain/notes/frontmatter';
import {
  basename,
  dirname,
  isInside,
  joinPath,
  pathKey,
  replacePrefix,
  sanitizeFileName,
  sanitizeFolder,
  stripMd,
  titleFromPath,
  uniquePath,
} from '@/domain/notes/paths';
import { buildFtsQuery } from '@/domain/notes/search';
import { nameKey } from '@/domain/notes/text';
import {
  buildGraph,
  type GraphData,
  type GraphInput,
  type GraphOptions,
} from '@/domain/notes/graph';
import type { Settings } from '@/domain/settings/schema';
import type { Clock, LogicalDate } from '@/domain/time';
import { getLogicalDate } from '@/domain/time';
import { isWritable } from '@/services/vault/guard';
import { VaultError, type VaultFs } from '@/services/vault/vaultFs';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { vaultFolders, type VaultFolders } from './folders';
import type { VaultIndex } from './vaultIndex';

export interface DailySnapshot {
  tasks: string[];
  habits: string[];
}

export interface NotesServiceDeps {
  fs: VaultFs;
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  index: VaultIndex;
  /** Today's tasks and habits, for `{{tasks_today}}` / `{{habits_today}}` in the daily template. */
  dailySnapshot?: (date: LogicalDate) => Promise<DailySnapshot>;
  /** Text of the built-in daily template in the UI language. */
  defaultDailyTemplate?: () => string;
}

export interface NoteContent {
  path: string;
  content: string;
  mtime: number;
  hash: string;
  /** Outside the app folder: the editor shows it read-only. */
  readOnly: boolean;
}

export interface RenamePreview {
  /** Notes inside the app folder whose links will be rewritten. */
  inside: number;
  /** Notes outside the app folder that link to it (rewritten only if the user confirms). */
  outside: number;
}

export interface RelocateResult {
  path: string;
  updatedFiles: number;
  skippedOutside: number;
}

export interface LinkTarget {
  /** What the list shows. */
  label: string;
  /** What is inserted between `[[` and `]]`. */
  insert: string;
  path: string;
  kind: 'note' | 'alias' | 'goal' | 'skill' | 'skill_tree' | 'daily';
  detail: string;
}

export interface UnlinkedMention {
  noteId: string;
  path: string;
  title: string;
  snippet: string;
}

const DEFAULT_DAILY_TEMPLATE =
  '# {{date}}\n\n## Tasks\n{{tasks_today}}\n\n## Habits\n{{habits_today}}\n\n## Notes\n\n';

export function createNotesService(deps: NotesServiceDeps) {
  const { fs, repos, clock, bus, index } = deps;

  const settings = (): Settings => deps.getSettings();
  const folders = (): VaultFolders => vaultFolders(settings(), index.appPrefix());
  const writable = (path: string): boolean => isWritable(path, index.appPrefix());
  const today = (): LogicalDate =>
    getLogicalDate(clock.now(), settings()['general.day_start_hour'], deps.timeZone);

  function entryExists(path: string): boolean {
    const key = pathKey(path);
    return (
      index.recordByPath(path) !== undefined ||
      index.entries().some((entry) => pathKey(entry.path) === key)
    );
  }

  function requireWritable(path: string): void {
    if (!writable(path)) throw new VaultError('read_only', `read_only: ${path}`);
  }

  // ---- Reading and saving ---------------------------------------------------------------------

  async function readNote(path: string): Promise<NoteContent> {
    const { content, mtime } = await fs.read(path);
    return { path, content, mtime, hash: hashText(content), readOnly: !writable(path) };
  }

  /**
   * Saves a note. With `expectedMtime` the write fails with a `conflict` error when the file was
   * changed on disk after the editor loaded it, so a local edit never silently overwrites it.
   */
  async function saveNote(
    path: string,
    content: string,
    expectedMtime?: number,
  ): Promise<{ mtime: number; noteId: string }> {
    requireWritable(path);
    const { mtime } = await fs.write(path, content, expectedMtime);
    const item = await index.indexWritten(path, content, mtime, 'app');
    if (!item) throw new Error(`Could not index ${path}`);
    bus.emit({ type: 'note.saved', noteId: item.record.id, path, words: item.record.wordCount });
    return { mtime, noteId: item.record.id };
  }

  async function writeNew(
    path: string,
    content: string,
    origin: 'app' = 'app',
  ): Promise<NoteRecord> {
    requireWritable(path);
    const { mtime } = await fs.write(path, content);
    const item = await index.indexWritten(path, content, mtime, origin);
    if (!item) throw new Error(`Could not index ${path}`);
    bus.emit({ type: 'note.created', noteId: item.record.id, path });
    return item.record;
  }

  // ---- Creating ---------------------------------------------------------------------------------

  /** A free path for a new note called `title` in `folder` (default: the notes folder). */
  function freeNotePath(title: string, folder?: string): string {
    const dir = folder ?? folders().notes;
    return uniquePath(joinPath(dir, `${sanitizeFileName(title)}.md`), entryExists);
  }

  async function createNote(input: {
    title: string;
    folder?: string;
    content?: string;
  }): Promise<NoteRecord> {
    const path = freeNotePath(input.title, input.folder);
    return writeNew(path, input.content ?? '');
  }

  /** Follows a link to a note that does not exist yet (Obsidian creates it on click). */
  async function createFromLink(target: string): Promise<NoteRecord> {
    const cleaned = stripMd(target.trim().replace(/^\/+/, ''));
    const wantedDir = cleaned.includes('/') ? joinPath(index.appPrefix(), dirname(cleaned)) : '';
    const folder =
      wantedDir !== '' && writable(joinPath(wantedDir, 'x.md')) ? wantedDir : undefined;
    return createNote({ title: basename(cleaned), folder });
  }

  async function createFolder(path: string): Promise<void> {
    const clean = sanitizeFolder(path);
    requireWritable(clean);
    await fs.mkdir(clean);
    await index.refreshEntries();
    bus.emit({ type: 'notes.changed', paths: ['*'] });
  }

  // ---- Renaming and moving ------------------------------------------------------------------------

  async function sourcesOf(noteIds: readonly string[]): Promise<Map<string, BacklinkRow>> {
    const sources = new Map<string, BacklinkRow>();
    for (const id of noteIds) {
      for (const row of await repos.notes.backlinks(id)) sources.set(row.noteId, row);
    }
    return sources;
  }

  async function previewRename(path: string): Promise<RenamePreview> {
    const record = index.recordByPath(path);
    if (!record) return { inside: 0, outside: 0 };
    let inside = 0;
    let outside = 0;
    for (const row of (await sourcesOf([record.id])).values()) {
      if (writable(row.path)) inside += 1;
      else outside += 1;
    }
    return { inside, outside };
  }

  /**
   * Renames / moves notes on disk and rewrites the links that pointed to them. `fsMoves` are the
   * actual file-system operations (a folder rename is one operation for many notes).
   */
  async function relocate(
    moves: readonly { from: string; to: string }[],
    fsMoves: readonly { from: string; to: string }[],
    updateOutside: boolean,
  ): Promise<{ updatedFiles: number; skippedOutside: number }> {
    for (const move of fsMoves) {
      requireWritable(move.from);
      requireWritable(move.to);
    }
    const before = index.resolver();
    const all = index.allRecords();
    const moved = new Map<string, string>(); // id → new path
    const movedRecords: NoteRecord[] = [];
    for (const move of moves) {
      const record = index.recordByPath(move.from);
      if (record) {
        moved.set(record.id, move.to);
        movedRecords.push(record);
      }
    }
    const after: ResolverNote[] = all.map((r) => {
      const path = moved.get(r.id) ?? r.path;
      return { id: r.id, path, title: titleFromPath(path), aliases: readAliases(r.frontmatter) };
    });
    const sources = await sourcesOf(movedRecords.map((r) => r.id));
    // Notes that move themselves are rewritten at their new location.
    for (const record of movedRecords) {
      if (!sources.has(record.id)) {
        sources.set(record.id, {
          noteId: record.id,
          path: record.path,
          title: record.title,
          targetRaw: '',
          kind: 'wikilink',
          links: 0,
        });
      }
    }

    for (const move of fsMoves) await fs.rename(move.from, move.to);
    await index.relocateIndexed(moves);
    for (const record of movedRecords) {
      const to = moved.get(record.id);
      if (to) bus.emit({ type: 'note.renamed', noteId: record.id, from: record.path, to });
    }

    let updatedFiles = 0;
    let skippedOutside = 0;
    for (const source of sources.values()) {
      const oldPath = source.path;
      const newPath = moved.get(source.noteId) ?? oldPath;
      const isInside = writable(newPath);
      let content: string;
      let mtime: number;
      try {
        ({ content, mtime } = await fs.read(newPath));
      } catch {
        continue;
      }
      let next = content;
      let changed = 0;
      for (const record of movedRecords) {
        const target = moved.get(record.id);
        if (!target) continue;
        const result = retargetLinks(
          next,
          parseLinks(next),
          oldPath,
          {
            oldNote: {
              id: record.id,
              path: record.path,
              title: record.title,
              aliases: readAliases(record.frontmatter),
            },
            newPath: target,
            before,
            after,
          },
          newPath,
        );
        next = result.content;
        changed += result.changed;
      }
      if (changed === 0) continue;
      if (!isInside && !updateOutside) {
        skippedOutside += 1;
        continue;
      }
      const written = isInside
        ? await fs.write(newPath, next, mtime)
        : await fs.rewriteExternal(newPath, next, mtime);
      await index.indexWritten(newPath, next, written.mtime, 'app');
      updatedFiles += 1;
    }
    return { updatedFiles, skippedOutside };
  }

  async function renameNote(
    path: string,
    newTitle: string,
    options: { updateOutside?: boolean } = {},
  ): Promise<RelocateResult> {
    requireWritable(path);
    const wanted = joinPath(dirname(path), `${sanitizeFileName(newTitle)}.md`);
    const target = uniquePath(wanted, entryExists, path);
    if (pathKey(target) === pathKey(path) && target === path) {
      return { path, updatedFiles: 0, skippedOutside: 0 };
    }
    const result = await relocate(
      [{ from: path, to: target }],
      [{ from: path, to: target }],
      options.updateOutside === true,
    );
    return { path: target, ...result };
  }

  async function moveNote(
    path: string,
    folder: string,
    options: { updateOutside?: boolean } = {},
  ): Promise<RelocateResult> {
    requireWritable(path);
    const dir = sanitizeFolder(folder);
    requireWritable(joinPath(dir, 'x.md'));
    const target = uniquePath(joinPath(dir, basename(path)), entryExists, path);
    if (target === path) return { path, updatedFiles: 0, skippedOutside: 0 };
    const result = await relocate(
      [{ from: path, to: target }],
      [{ from: path, to: target }],
      options.updateOutside === true,
    );
    return { path: target, ...result };
  }

  async function renameFolder(
    path: string,
    newName: string,
    options: { updateOutside?: boolean } = {},
  ): Promise<RelocateResult> {
    requireWritable(path);
    const target = joinPath(dirname(path), sanitizeFileName(newName));
    if (entryExists(target) && pathKey(target) !== pathKey(path)) {
      throw new VaultError('exists', `exists: ${target}`);
    }
    const moves = index
      .allRecords()
      .filter((r) => isInside(r.path, path))
      .map((r) => ({ from: r.path, to: replacePrefix(r.path, path, target) }));
    const result = await relocate(
      moves,
      [{ from: path, to: target }],
      options.updateOutside === true,
    );
    return { path: target, ...result };
  }

  // ---- Deleting ---------------------------------------------------------------------------------------

  /** Moves a note to the app folder's `.trash`; nothing is erased. */
  async function deleteNote(path: string): Promise<void> {
    requireWritable(path);
    const record = index.recordByPath(path);
    await fs.trash(path);
    const removed = await index.removeIndexed(path);
    const gone = removed ?? record;
    if (gone) bus.emit({ type: 'note.deleted', noteId: gone.id, path });
  }

  async function deleteFolder(path: string): Promise<void> {
    requireWritable(path);
    const inside = index.allRecords().filter((r) => isInside(r.path, path));
    await fs.trash(path);
    for (const record of inside) {
      await index.removeIndexed(record.path);
      bus.emit({ type: 'note.deleted', noteId: record.id, path: record.path });
    }
    await index.refreshEntries();
    bus.emit({ type: 'notes.changed', paths: ['*'] });
  }

  // ---- Daily notes and templates ----------------------------------------------------------------------

  async function renderDaily(date: LogicalDate): Promise<string> {
    const cfg = settings();
    let template = deps.defaultDailyTemplate?.() ?? DEFAULT_DAILY_TEMPLATE;
    const custom = cfg['vault.daily_template'];
    if (custom) {
      try {
        template = (await fs.read(custom.endsWith('.md') ? custom : `${custom}.md`)).content;
      } catch {
        // A missing template file falls back to the built-in one.
      }
    }
    const snapshot = (await deps.dailySnapshot?.(date)) ?? { tasks: [], habits: [] };
    const list = (items: string[]): string => items.map((item) => `- [ ] ${item}`).join('\n');
    return renderTemplate(template, {
      date,
      time: clock.now().toTimeString().slice(0, 5),
      tasksToday: list(snapshot.tasks),
      habitsToday: list(snapshot.habits),
    });
  }

  /** Today's (or any day's) note, created from the template when it does not exist yet. */
  async function openDaily(
    date: LogicalDate = today(),
  ): Promise<{ path: string; created: boolean }> {
    const path = dailyNotePath(folders().daily, settings()['vault.daily_format'], date);
    if (index.recordByPath(path)) return { path, created: false };
    const stat = await fs.stat(path);
    if (stat) {
      await index.applyChanges([{ path, state: 'present' }]);
      return { path, created: false };
    }
    await writeNew(path, await renderDaily(date));
    return { path, created: true };
  }

  /**
   * Adds a line to a day's note (creating the note from the template first), e.g. the dashboard's
   * quick-note widget. The text goes at the end as a time-stamped list item; the write passes the
   * mtime that was read, so a concurrent edit in Obsidian is reported instead of overwritten.
   */
  async function appendToDaily(
    text: string,
    date: LogicalDate = today(),
  ): Promise<{ path: string } | undefined> {
    const clean = text.trim();
    if (!clean) return undefined;
    const { path } = await openDaily(date);
    const note = await readNote(path);
    const time = clock.now().toTimeString().slice(0, 5);
    // A multi-line note stays one list item: continuation lines are indented under it.
    const line = `- ${time} ${clean.replace(/\r?\n/g, '\n  ')}`;
    const base = note.content.endsWith('\n') ? note.content : `${note.content}\n`;
    await saveNote(path, `${base}${line}\n`, note.mtime);
    return { path };
  }

  function listTemplates(): NoteRecord[] {
    const dir = folders().templates;
    return index
      .allRecords()
      .filter((r) => isInside(r.path, dir))
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  }

  async function createFromTemplate(
    templatePath: string,
    title: string,
    folder?: string,
  ): Promise<NoteRecord> {
    const { content } = await fs.read(templatePath);
    const date = today();
    const snapshot = (await deps.dailySnapshot?.(date)) ?? { tasks: [], habits: [] };
    const list = (items: string[]): string => items.map((item) => `- [ ] ${item}`).join('\n');
    const rendered = renderTemplate(content, {
      date,
      title,
      time: clock.now().toTimeString().slice(0, 5),
      tasksToday: list(snapshot.tasks),
      habitsToday: list(snapshot.habits),
    });
    return createNote({ title, folder, content: rendered });
  }

  // ---- Attachments ----------------------------------------------------------------------------------------

  async function saveAttachment(
    fileName: string,
    bytes: Uint8Array,
  ): Promise<{ path: string; name: string }> {
    const safe = sanitizeFileName(fileName.replace(/\.[^.]+$/, ''), 'file');
    const ext = /\.[A-Za-z0-9]{1,8}$/.exec(fileName)?.[0] ?? '';
    const path = uniquePath(
      joinPath(folders().attachments, `${safe}${ext.toLowerCase()}`),
      entryExists,
    );
    requireWritable(path);
    await fs.writeBytes(path, bytes);
    await index.refreshEntries();
    return { path, name: basename(path) };
  }

  async function readAttachment(
    name: string,
    fromPath: string,
  ): Promise<{ path: string; bytes: Uint8Array } | null> {
    const path = index.attachmentPath(name, fromPath);
    if (!path) return null;
    return { path, bytes: await fs.readBytes(path) };
  }

  // ---- Queries for the UI ----------------------------------------------------------------------------------

  async function search(query: string, limit = 30): Promise<SearchHit[]> {
    const match = buildFtsQuery(query);
    if (match === null) return [];
    return repos.notes.search(match, limit);
  }

  async function backlinks(path: string): Promise<BacklinkRow[]> {
    const record = index.recordByPath(path);
    return record ? repos.notes.backlinks(record.id) : [];
  }

  /** Notes that mention this note's title in plain text without linking to it. */
  async function unlinkedMentions(path: string): Promise<UnlinkedMention[]> {
    const record = index.recordByPath(path);
    if (!record) return [];
    const phrase = record.title.replace(/"/g, ' ').trim();
    if (phrase === '') return [];
    const match = buildFtsQuery(`"${phrase}"`);
    if (match === null) return [];
    const linked = new Set((await repos.notes.backlinks(record.id)).map((b) => b.noteId));
    const hits = await repos.notes.search(match, 40);
    return hits
      .filter((hit) => hit.id !== record.id && !linked.has(hit.id))
      .map((hit) => ({ noteId: hit.id, path: hit.path, title: hit.title, snippet: hit.snippet }));
  }

  function headingsOf(content: string): Heading[] {
    return parseHeadings(content);
  }

  /** Everything `[[` autocompletion offers: notes, aliases and mirror notes of goals / skills. */
  function linkTargets(): LinkTarget[] {
    const records = index.allRecords();
    const all: ResolverNote[] = records.map((r) => ({
      id: r.id,
      path: r.path,
      title: r.title,
      aliases: readAliases(r.frontmatter),
    }));
    const counts = new Map<string, number>();
    for (const note of all) {
      const key = nameKey(note.title);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const out: LinkTarget[] = [];
    for (const record of records) {
      const note = all.find((n) => n.id === record.id);
      if (!note) continue;
      const insert =
        (counts.get(nameKey(record.title)) ?? 0) > 1 ? shortestLinkTarget(note, all) : record.title;
      const kind: LinkTarget['kind'] =
        record.kind === 'entity_mirror'
          ? record.entityType === 'goal'
            ? 'goal'
            : record.entityType === 'skill_tree'
              ? 'skill_tree'
              : 'skill'
          : record.kind === 'daily'
            ? 'daily'
            : 'note';
      out.push({
        label: record.title,
        insert,
        path: record.path,
        kind,
        detail: dirname(record.path),
      });
      for (const alias of readAliases(record.frontmatter)) {
        out.push({
          label: alias,
          insert: `${insert}|${alias}`,
          path: record.path,
          kind: 'alias',
          detail: record.title,
        });
      }
    }
    return out;
  }

  async function tags(): Promise<{ tag: string; count: number }[]> {
    return repos.notes.tagCounts();
  }

  /** Index rows → graph (the Graph page and the local graph both start here). */
  async function graph(options: Omit<GraphOptions, 'appFolder'>): Promise<GraphData> {
    const records = index.allRecords();
    const tagRows = await repos.notes.allTags();
    const tagsByNote = new Map<string, string[]>();
    for (const row of tagRows)
      tagsByNote.set(row.note_id, [...(tagsByNote.get(row.note_id) ?? []), row.tag]);
    const links = await repos.notes.allLinks();
    const mentions = await repos.notes.allMentions();
    const goals = await repos.goals.listLive();
    const skills = await repos.skills.listSkills();
    const edges = await repos.skills.listEdges();
    const bySkill = await repos.skills.goalsOfSkills(skills.map((s) => s.id));
    const goalSkills: GraphInput['goalSkills'] = [];
    for (const [skillId, goalIds] of bySkill) {
      for (const goalId of goalIds) goalSkills.push({ goalId, skillId });
    }
    const tasks = options.showTasks ? await repos.tasks.listOpenTopLevel() : [];
    const input: GraphInput = {
      notes: records.map((r) => ({
        id: r.id,
        path: r.path,
        title: r.title,
        kind: r.kind,
        entityType: r.entityType,
        entityId: r.entityId,
        tags: tagsByNote.get(r.id) ?? [],
        mtime: r.fileMtime,
      })),
      links: links.map((l) => ({
        fromId: l.fromId,
        toId: l.toId,
        kind: l.kind,
        target: l.targetRaw,
      })),
      entityLinks: mentions,
      goals: goals.map((g) => ({ id: g.id, title: g.title })),
      skills: skills.map((s) => ({ id: s.id, name: s.name })),
      goalSkills,
      prerequisites: edges.map((e) => ({ fromSkillId: e.fromSkillId, toSkillId: e.toSkillId })),
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, goalId: t.goalId })),
    };
    return buildGraph(input, { ...options, appFolder: index.appPrefix() });
  }

  return {
    folders,
    isWritable: writable,
    readNote,
    saveNote,
    createNote,
    createFromLink,
    createFolder,
    previewRename,
    renameNote,
    moveNote,
    renameFolder,
    deleteNote,
    deleteFolder,
    openDaily,
    appendToDaily,
    listTemplates,
    createFromTemplate,
    saveAttachment,
    readAttachment,
    search,
    backlinks,
    unlinkedMentions,
    headingsOf,
    linkTargets,
    tags,
    graph,
    freeNotePath,
  };
}

export type NotesService = ReturnType<typeof createNotesService>;
