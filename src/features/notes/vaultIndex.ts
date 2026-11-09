/**
 * The vault index (docs/obsidian.md "Two-way sync rules" → Files → app).
 *
 * Keeps the `notes` tables in step with the Markdown files: a scan at start-up (incremental:
 * only files whose time changed are read), watcher batches while the app runs, and single saves
 * from the editor. It also owns the in-memory view the UI needs at once — the record list, the
 * link resolver and the attachment map — so the editor never waits on SQL for autocompletion.
 */
import type { Repositories } from '@/db/instance';
import type { NoteKind, NoteRecord, NoteOrigin, UpsertNote } from '@/db/repositories/notesRepo';
import { parseDailyPath } from '@/domain/notes/daily';
import { readAliases } from '@/domain/notes/frontmatter';
import { hashText } from '@/domain/notes/hash';
import {
  createLinkResolver,
  isAttachmentTarget,
  type LinkResolver,
  type ResolverNote,
} from '@/domain/notes/links';
import { MIRROR_TYPES } from '@/domain/notes/mirror';
import { parseNote, targetOfRaw, type ParsedNote } from '@/domain/notes/parse';
import { basename, isMarkdown, pathKey, titleFromPath } from '@/domain/notes/paths';
import { foldYo, nameKey } from '@/domain/notes/text';
import type { VaultEntry } from '@/domain/notes/tree';
import type { Settings } from '@/domain/settings/schema';
import type { Clock } from '@/domain/time';
import { newId } from '@/lib/id';
import { isIgnoredPath } from '@/services/vault/guard';
import type { VaultChange, VaultFs, VaultInfo } from '@/services/vault/vaultFs';
import type { DomainEventMap, EventBus } from '@/services/bus';
import { compileIgnore, foldersToCreate, vaultFolders } from './folders';
import type { ParseBackend } from './parseBackend';

const READ_BATCH = 150;
const SELF_WRITE_TTL_MS = 20_000;
/** Mentions are only derived for these mirror types. */
const MENTION_TYPES = new Set(['goal', 'skill']);

export interface VaultIndexDeps {
  fs: VaultFs;
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  bus: EventBus<DomainEventMap>;
  parser: ParseBackend;
}

export interface SyncSummary {
  added: number;
  updated: number;
  removed: number;
  renamed: number;
}

interface IngestOptions {
  origin: NoteOrigin;
  /** Keep this id (a renamed file) instead of looking the path up. */
  reuseId?: string;
}

interface FileToIngest {
  path: string;
  content: string;
  mtime: number;
  options: IngestOptions;
}

interface Ingested {
  record: NoteRecord;
  parsed: ParsedNote;
  isNew: boolean;
  contentChanged: boolean;
  /** Title, aliases, kind or path changed: other notes' links may now resolve differently. */
  structural: boolean;
}

export function createVaultIndex(deps: VaultIndexDeps) {
  const { fs, repos, clock, bus } = deps;

  let info: VaultInfo | null = null;
  let unsubscribeWatcher: (() => void) | null = null;
  const records = new Map<string, NoteRecord>(); // id → record
  const byPath = new Map<string, string>(); // pathKey → id
  let entries: VaultEntry[] = [];
  const attachments = new Map<string, string[]>(); // nameKey(file name) → paths
  let resolver: LinkResolver | null = null;
  const selfWrites = new Map<string, { hash: string; at: number }[]>();
  let queue: Promise<unknown> = Promise.resolve();

  /** Index work is serialised: a scan, a watcher batch and a save never interleave. */
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  const ignored = (path: string): boolean =>
    isIgnoredPath(path) || compileIgnore(deps.getSettings()['vault.ignore'])(path);

  const appPrefix = (): string => info?.writePrefix ?? '';

  function setRecord(record: NoteRecord): void {
    const previous = records.get(record.id);
    if (previous) byPath.delete(pathKey(previous.path));
    records.set(record.id, record);
    byPath.set(pathKey(record.path), record.id);
    resolver = null;
  }

  function dropRecord(id: string): void {
    const previous = records.get(id);
    if (!previous) return;
    records.delete(id);
    byPath.delete(pathKey(previous.path));
    resolver = null;
  }

  function resolverNotes(): ResolverNote[] {
    return [...records.values()].map((r) => ({
      id: r.id,
      path: r.path,
      title: r.title,
      aliases: readAliases(r.frontmatter),
    }));
  }

  function getResolver(): LinkResolver {
    resolver ??= createLinkResolver(resolverNotes());
    return resolver;
  }

  function rebuildAttachments(): void {
    attachments.clear();
    for (const entry of entries) {
      if (entry.dir || isMarkdown(entry.path)) continue;
      const key = nameKey(basename(entry.path));
      attachments.set(key, [...(attachments.get(key) ?? []), entry.path]);
    }
  }

  // ---- Self-write bookkeeping ------------------------------------------------------------------

  function markSelfWrite(path: string, content: string): void {
    const key = pathKey(path);
    const now = clock.now().getTime();
    const list = (selfWrites.get(key) ?? []).filter((w) => now - w.at < SELF_WRITE_TTL_MS);
    list.push({ hash: hashText(content), at: now });
    selfWrites.set(key, list);
  }

  function consumeSelfWrite(path: string, hash: string): boolean {
    const key = pathKey(path);
    const list = selfWrites.get(key);
    if (!list) return false;
    const now = clock.now().getTime();
    const index = list.findIndex((w) => w.hash === hash && now - w.at < SELF_WRITE_TTL_MS);
    if (index < 0) return false;
    list.splice(index, 1);
    if (list.length === 0) selfWrites.delete(key);
    return true;
  }

  // ---- Ingest ----------------------------------------------------------------------------------

  function classify(
    path: string,
    parsed: ParsedNote,
  ): {
    kind: NoteKind;
    entityType: string | null;
    entityId: string | null;
  } {
    if (
      parsed.llgId &&
      parsed.llgType &&
      (MIRROR_TYPES as readonly string[]).includes(parsed.llgType)
    ) {
      return { kind: 'entity_mirror', entityType: parsed.llgType, entityId: parsed.llgId };
    }
    const settings = deps.getSettings();
    const folders = vaultFolders(settings, appPrefix());
    if (parseDailyPath(folders.daily, settings['vault.daily_format'], path) !== null) {
      return { kind: 'daily', entityType: null, entityId: null };
    }
    return { kind: 'note', entityType: null, entityId: null };
  }

  /**
   * Parses files, stores notes, tags, links and the full-text row. Links are resolved with what
   * is known now; `reresolve()` fixes the rest once the whole batch (or scan) is in.
   */
  async function ingest(files: readonly FileToIngest[]): Promise<Ingested[]> {
    if (files.length === 0) return [];
    const parsedList = await deps.parser.parse(
      files.map((f) => ({ path: f.path, content: f.content })),
    );
    const upserts: UpsertNote[] = [];
    const results: Ingested[] = [];

    for (const [index, file] of files.entries()) {
      const parsed = parsedList[index];
      if (!parsed) continue;
      const existingId = file.options.reuseId ?? byPath.get(pathKey(file.path));
      const previous = existingId ? records.get(existingId) : undefined;
      const hash = hashText(file.content);
      const meta = classify(file.path, parsed);
      const id = existingId ?? newId(clock.now());
      upserts.push({
        id,
        path: file.path,
        title: parsed.title,
        kind: meta.kind,
        entityType: meta.entityType,
        entityId: meta.entityId,
        frontmatter: parsed.frontmatter,
        contentHash: hash,
        wordCount: parsed.wordCount,
        fileMtime: file.mtime,
        origin: file.options.origin,
      });
      const now = clock.now().toISOString();
      const record: NoteRecord = {
        id,
        path: file.path,
        title: parsed.title,
        kind: meta.kind,
        entityType: meta.entityType,
        entityId: meta.entityId,
        frontmatter: parsed.frontmatter,
        contentHash: hash,
        wordCount: parsed.wordCount,
        fileMtime: file.mtime,
        origin: previous?.origin ?? file.options.origin,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      };
      setRecord(record);
      results.push({
        record,
        parsed,
        isNew: previous === undefined,
        contentChanged: previous?.contentHash !== hash,
        structural:
          previous?.path !== file.path ||
          previous.title !== parsed.title ||
          previous.kind !== meta.kind ||
          JSON.stringify(readAliases(previous.frontmatter)) !== JSON.stringify(parsed.aliases),
      });
    }

    const live = getResolver();
    const derived = results.map(({ record, parsed }) => ({
      id: record.id,
      path: record.path,
      title: foldYo(`${record.title} ${parsed.aliases.join(' ')}`),
      searchBody: parsed.searchBody,
      tags: parsed.tags,
      links: parsed.links.map((link) => ({
        id: crypto.randomUUID(),
        targetRaw: link.raw,
        kind: link.kind,
        toId: live.resolve(link, record.path)?.id ?? null,
      })),
    }));
    // The FTS "path" column is searchable too: fold it like the rest.
    for (const d of derived) d.path = foldYo(d.path);

    try {
      await repos.inTx(async (r) => {
        await r.notes.upsertMany(upserts);
        await r.notes.replaceDerived(derived);
      });
    } catch (error) {
      await loadRecords();
      throw error;
    }
    return results;
  }

  async function loadRecords(): Promise<void> {
    records.clear();
    byPath.clear();
    resolver = null;
    for (const record of await repos.notes.listAll()) setRecord(record);
  }

  // ---- Link resolution and mentions ----------------------------------------------------------------

  /** Re-resolves every stored link against the current set of notes, then refreshes mentions. */
  async function reresolve(): Promise<void> {
    const live = getResolver();
    const links = await repos.notes.allLinks();
    const updates: { id: string; toId: string | null }[] = [];
    const resolved = new Map<string, string | null>();
    for (const link of links) {
      const from = records.get(link.fromId);
      if (!from) continue;
      const { target, markdownStyle } = targetOfRaw(link.kind, link.targetRaw);
      const toId = isAttachmentTarget(target)
        ? null
        : (live.resolve({ target, markdownStyle }, from.path)?.id ?? null);
      resolved.set(link.id, toId);
      if (toId !== link.toId) updates.push({ id: link.id, toId });
    }
    if (updates.length > 0) await repos.notes.setLinkTargets(updates);
    await syncMentions(links.map((l) => ({ ...l, toId: resolved.get(l.id) ?? l.toId })));
  }

  /** note ↔ goal/skill rows derived from links to mirror notes (docs/obsidian.md). */
  async function syncMentions(
    links: readonly { fromId: string; toId: string | null }[],
    scope: ReadonlySet<string> | null = null,
  ): Promise<void> {
    const wanted = new Map<string, Map<string, { type: string; id: string }>>();
    for (const link of links) {
      if (!link.toId || link.toId === link.fromId) continue;
      const target = records.get(link.toId);
      if (target?.kind !== 'entity_mirror' || !target.entityType || !target.entityId) continue;
      if (!MENTION_TYPES.has(target.entityType)) continue;
      const from = records.get(link.fromId);
      if (!from || from.kind === 'entity_mirror') continue;
      const forNote = wanted.get(link.fromId) ?? new Map<string, { type: string; id: string }>();
      forNote.set(`${target.entityType}:${target.entityId}`, {
        type: target.entityType,
        id: target.entityId,
      });
      wanted.set(link.fromId, forNote);
    }
    const current = new Map<string, Set<string>>();
    for (const m of await repos.notes.allMentions()) {
      const set = current.get(m.noteId) ?? new Set<string>();
      set.add(`${m.entityType}:${m.entityId}`);
      current.set(m.noteId, set);
    }
    const touched = scope ?? new Set([...wanted.keys(), ...current.keys()]);
    for (const noteId of touched) {
      const want = wanted.get(noteId);
      const have = current.get(noteId);
      const wantKeys = new Set(want?.keys() ?? []);
      const same = wantKeys.size === (have?.size ?? 0) && [...wantKeys].every((k) => have?.has(k));
      if (same || !records.has(noteId)) continue;
      await repos.notes.setMentions(noteId, [...(want?.values() ?? [])]);
    }
  }

  // ---- Syncing files with the index ---------------------------------------------------------------------

  function emitChanged(paths: string[]): void {
    if (paths.length > 0) bus.emit({ type: 'notes.changed', paths });
  }

  /**
   * Brings the index in line with the listed files. `present` paths are read and indexed when
   * their content differs; `missing` paths are removed (unless the same content or the same
   * mirror identity reappeared under another name — a rename or move).
   */
  async function syncFiles(
    present: readonly { path: string; mtime?: number }[],
    missing: readonly string[],
    origin: NoteOrigin,
  ): Promise<SyncSummary> {
    const summary: SyncSummary = { added: 0, updated: 0, removed: 0, renamed: 0 };
    const gone = new Map<string, NoteRecord>(); // id → record whose file is missing
    for (const path of missing) {
      const id = byPath.get(pathKey(path));
      const record = id ? records.get(id) : undefined;
      if (record) gone.set(record.id, record);
    }
    const goneByHash = new Map<string, NoteRecord>();
    const goneByEntity = new Map<string, NoteRecord>();
    for (const record of gone.values()) {
      if (record.contentHash) goneByHash.set(record.contentHash, record);
      if (record.entityType && record.entityId) {
        goneByEntity.set(`${record.entityType}:${record.entityId}`, record);
      }
    }

    const touchedPaths: string[] = [];
    const oldPathOf = new Map<string, string>(); // id → path before an outside rename
    let structural = false;

    for (let i = 0; i < present.length; i += READ_BATCH) {
      const slice = present.slice(i, i + READ_BATCH);
      const reads = await fs.readMany(slice.map((p) => p.path));
      const files: FileToIngest[] = [];
      const touches: { id: string; mtime: number }[] = [];
      for (const read of reads) {
        if (read.content === null) continue;
        const hash = hashText(read.content);
        const existingId = byPath.get(pathKey(read.path));
        const existing = existingId ? records.get(existingId) : undefined;
        if (existing) {
          if (consumeSelfWrite(read.path, hash)) continue;
          if (existing.contentHash === hash && existing.path === read.path) {
            if (existing.fileMtime !== read.mtime)
              touches.push({ id: existing.id, mtime: read.mtime });
            continue;
          }
          files.push({
            path: read.path,
            content: read.content,
            mtime: read.mtime,
            options: { origin },
          });
          continue;
        }
        // A new path: maybe the new name of a note that went missing in this same batch.
        const meta = classify(read.path, parseNote(read.path, read.content));
        const moved =
          goneByHash.get(hash) ??
          (meta.entityType && meta.entityId
            ? goneByEntity.get(`${meta.entityType}:${meta.entityId}`)
            : undefined);
        if (moved && gone.has(moved.id)) {
          gone.delete(moved.id);
          oldPathOf.set(moved.id, moved.path);
          summary.renamed += 1;
          files.push({
            path: read.path,
            content: read.content,
            mtime: read.mtime,
            options: { origin: moved.origin, reuseId: moved.id },
          });
        } else {
          files.push({
            path: read.path,
            content: read.content,
            mtime: read.mtime,
            options: { origin },
          });
        }
      }
      for (const touch of touches) {
        await repos.notes.touch(touch.id, touch.mtime);
        const record = records.get(touch.id);
        if (record) record.fileMtime = touch.mtime;
      }
      const ingested = await ingest(files);
      const optionsByPath = new Map(files.map((f) => [f.path, f.options]));
      const quiet = new Set<string>();
      for (const item of ingested) {
        touchedPaths.push(item.record.path);
        const renamedHere = optionsByPath.get(item.record.path)?.reuseId !== undefined;
        const from = oldPathOf.get(item.record.id);
        if (renamedHere && from) {
          bus.emit({ type: 'note.renamed', noteId: item.record.id, from, to: item.record.path });
        }
        if (item.structural) structural = true;
        if (item.isNew) summary.added += 1;
        else if (!renamedHere) {
          summary.updated += 1;
          bus.emit({ type: 'note.external_change', path: item.record.path });
        }
        if (!item.structural) quiet.add(item.record.id);
      }
      // Without a structural change the links were resolved correctly during ingest; only the
      // mentions of the changed notes need a look.
      if (quiet.size > 0 && !structural) {
        const links: { fromId: string; toId: string | null }[] = [];
        for (const id of quiet) {
          for (const l of await repos.notes.linksFrom(id)) links.push({ fromId: id, toId: l.toId });
        }
        await syncMentions(links, quiet);
      }
    }

    if (gone.size > 0) {
      const ids = [...gone.keys()];
      await repos.inTx((r) => r.notes.deleteMany(ids));
      for (const record of gone.values()) {
        touchedPaths.push(record.path);
        dropRecord(record.id);
        bus.emit({ type: 'note.deleted', noteId: record.id, path: record.path });
      }
      summary.removed += gone.size;
      structural = true;
    }

    if (structural) await reresolve();
    emitChanged(touchedPaths);
    return summary;
  }

  async function refreshEntries(): Promise<VaultEntry[]> {
    entries = await fs.scan();
    rebuildAttachments();
    return entries;
  }

  /** The start-up scan: only files whose modification time differs from the index are read. */
  function syncAll(): Promise<SyncSummary> {
    return serial(async () => {
      const first = records.size === 0;
      const all = await refreshEntries();
      const present: { path: string; mtime: number }[] = [];
      const seen = new Set<string>();
      for (const entry of all) {
        if (entry.dir || !isMarkdown(entry.path) || ignored(entry.path)) continue;
        seen.add(pathKey(entry.path));
        const id = byPath.get(pathKey(entry.path));
        const record = id ? records.get(id) : undefined;
        if (record?.fileMtime !== entry.mtime || record.path !== entry.path) {
          present.push({ path: entry.path, mtime: entry.mtime });
        }
      }
      const missing = [...records.values()]
        .filter((r) => !seen.has(pathKey(r.path)))
        .map((r) => r.path);
      const summary = await syncFiles(present, missing, first ? 'import' : 'external');
      emitChanged(['*']);
      return summary;
    });
  }

  /** A watcher batch. Folders and attachments only refresh the listing. */
  function applyChanges(changes: readonly VaultChange[]): Promise<SyncSummary> {
    return serial(async () => {
      const present: { path: string }[] = [];
      const missing: string[] = [];
      let listing = false;
      for (const change of changes) {
        if (ignored(change.path)) continue;
        if (!isMarkdown(change.path)) {
          listing = true;
          continue;
        }
        if (change.state === 'present') present.push({ path: change.path });
        else missing.push(change.path);
      }
      const known = (path: string): boolean => byPath.has(pathKey(path));
      if (present.some((p) => !known(p.path)) || missing.some(known)) listing = true;
      const summary = await syncFiles(present, missing, 'external');
      if (listing) {
        await refreshEntries();
        emitChanged(['*']);
      }
      return summary;
    });
  }

  // ---- Operations used by the notes service -----------------------------------------------------------

  /** Indexes content the app just wrote itself (no re-read; the watcher echo is ignored). */
  function indexWritten(
    path: string,
    content: string,
    mtime: number,
    origin: NoteOrigin,
  ): Promise<Ingested | undefined> {
    return serial(async () => {
      markSelfWrite(path, content);
      const [item] = await ingest([{ path, content, mtime, options: { origin } }]);
      if (!item) return undefined;
      if (item.structural) {
        await reresolve();
        await refreshEntries();
      } else {
        const links = (await repos.notes.linksFrom(item.record.id)).map((l) => ({
          fromId: item.record.id,
          toId: l.toId,
        }));
        await syncMentions(links, new Set([item.record.id]));
      }
      return item;
    });
  }

  /** Forgets a note whose file the app removed itself (moved to the trash). */
  function removeIndexed(path: string): Promise<NoteRecord | undefined> {
    return serial(async () => {
      const id = byPath.get(pathKey(path));
      const record = id ? records.get(id) : undefined;
      if (!record) return undefined;
      await repos.inTx((r) => r.notes.deleteMany([record.id]));
      dropRecord(record.id);
      await reresolve();
      await refreshEntries();
      return record;
    });
  }

  /** Moves records after the app renamed files on disk (paths and titles only). */
  function relocateIndexed(moves: readonly { from: string; to: string }[]): Promise<void> {
    return serial(async () => {
      for (const move of moves) {
        const id = byPath.get(pathKey(move.from));
        const record = id ? records.get(id) : undefined;
        if (!record) continue;
        const title = titleFromPath(move.to);
        await repos.notes.rename(record.id, move.to, title);
        setRecord({ ...record, path: move.to, title });
      }
      await reresolve();
      await refreshEntries();
    });
  }

  // ---- Lifecycle ---------------------------------------------------------------------------------

  async function open(): Promise<VaultInfo> {
    const settings = deps.getSettings();
    const builtin = settings['vault.mode'] === 'builtin' || settings['vault.path'] === null;
    info = await fs.configure({
      builtin,
      root: builtin ? null : settings['vault.path'],
      appFolder: settings['vault.app_folder'],
    });
    for (const folder of foldersToCreate(vaultFolders(settings, info.writePrefix))) {
      if (folder !== '') await fs.mkdir(folder);
    }
    await loadRecords();
    bus.emit({ type: 'vault.opened', mode: builtin ? 'builtin' : 'obsidian' });
    return info;
  }

  async function watch(): Promise<void> {
    unsubscribeWatcher?.();
    unsubscribeWatcher = await fs.onChanged((changes) => {
      applyChanges(changes).catch((error: unknown) => {
        console.error('[notes] applying vault changes failed', error);
      });
    });
    await fs.watchStart();
  }

  async function close(): Promise<void> {
    unsubscribeWatcher?.();
    unsubscribeWatcher = null;
    await fs.watchStop().catch(() => undefined);
  }

  /** Forgets the whole index (the user switched vaults). */
  async function reset(): Promise<void> {
    await serial(async () => {
      await repos.notes.clear();
      records.clear();
      byPath.clear();
      resolver = null;
      entries = [];
      attachments.clear();
    });
  }

  return {
    open,
    watch,
    close,
    reset,
    syncAll,
    applyChanges,
    indexWritten,
    removeIndexed,
    relocateIndexed,
    refreshEntries: () => serial(refreshEntries),
    markSelfWrite,
    info: (): VaultInfo | null => info,
    appPrefix,
    entries: (): readonly VaultEntry[] => entries,
    allRecords: (): NoteRecord[] => [...records.values()],
    recordByPath: (path: string): NoteRecord | undefined => {
      const id = byPath.get(pathKey(path));
      return id ? records.get(id) : undefined;
    },
    recordById: (id: string): NoteRecord | undefined => records.get(id),
    resolver: getResolver,
    /** Where an embedded file such as `photo.png` lives (the one nearest to `fromPath`). */
    attachmentPath: (name: string, fromPath: string): string | null => {
      const list = attachments.get(nameKey(basename(name)));
      if (!list || list.length === 0) return null;
      const wanted = nameKey(name);
      const exact = list.find((p) => nameKey(p).endsWith(wanted));
      return (
        exact ??
        list.find((p) => p.startsWith(fromPath.slice(0, fromPath.lastIndexOf('/')))) ??
        list[0] ??
        null
      );
    },
    isIgnored: ignored,
  };
}

export type VaultIndex = ReturnType<typeof createVaultIndex>;
