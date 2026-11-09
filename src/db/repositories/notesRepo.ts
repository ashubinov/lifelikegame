/**
 * The notes index (docs/02-data-model.md "Notes index"): a mirror of the Markdown files of the
 * vault with their links, tags and full-text index. Files stay the source of truth; everything in
 * here can be rebuilt by a rescan.
 *
 * Writes are batched (multi-row statements): indexing 5,000 notes must stay far below the 10 s
 * budget even though every statement is an IPC round trip in the real app.
 */
import { z } from 'zod';
import type { Clock } from '@/domain/time';
import type { DbExecutor } from '../client';
import { isoTimestamp } from '../schemas/common';

export const NOTE_KINDS = ['note', 'daily', 'entity_mirror'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTE_ORIGINS = ['app', 'import', 'external'] as const;
export type NoteOrigin = (typeof NOTE_ORIGINS)[number];

const noteRowSchema = z.object({
  id: z.string(),
  path: z.string(),
  title: z.string(),
  kind: z.enum(NOTE_KINDS).catch('note'),
  entity_type: z.string().nullable(),
  entity_id: z.string().nullable(),
  frontmatter: z.string(),
  content_hash: z.string().nullable(),
  word_count: z.number().int(),
  file_mtime: z.number().nullable(),
  origin: z.enum(NOTE_ORIGINS).catch('app'),
  created_at: isoTimestamp,
  updated_at: isoTimestamp,
});

export interface NoteRecord {
  id: string;
  path: string;
  title: string;
  kind: NoteKind;
  entityType: string | null;
  entityId: string | null;
  frontmatter: Record<string, unknown>;
  contentHash: string | null;
  wordCount: number;
  fileMtime: number | null;
  origin: NoteOrigin;
  createdAt: string;
  updatedAt: string;
}

function parseFrontmatter(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapNote(row: z.infer<typeof noteRowSchema>): NoteRecord {
  return {
    id: row.id,
    path: row.path,
    title: row.title,
    kind: row.kind,
    entityType: row.entity_type,
    entityId: row.entity_id,
    frontmatter: parseFrontmatter(row.frontmatter),
    contentHash: row.content_hash,
    wordCount: row.word_count,
    fileMtime: row.file_mtime,
    origin: row.origin,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const NOTE_COLUMNS =
  'id, path, title, kind, entity_type, entity_id, frontmatter, content_hash, word_count, file_mtime, origin, created_at, updated_at';

export interface UpsertNote {
  id: string;
  path: string;
  title: string;
  kind: NoteKind;
  entityType: string | null;
  entityId: string | null;
  frontmatter: Record<string, unknown>;
  contentHash: string;
  wordCount: number;
  fileMtime: number;
  /** Used only when the row is created; an existing row keeps its origin and creation time. */
  origin: NoteOrigin;
}

export interface DerivedNote {
  id: string;
  path: string;
  title: string;
  searchBody: string;
  tags: readonly string[];
  links: readonly { id: string; targetRaw: string; kind: string; toId: string | null }[];
}

export interface BacklinkRow {
  noteId: string;
  path: string;
  title: string;
  /** The first link as written, for display. */
  targetRaw: string;
  kind: string;
  /** How many links in that note point here. */
  links: number;
}

export interface SearchHit {
  id: string;
  path: string;
  title: string;
  /** Text with `<mark>…</mark>` around the matches. */
  snippet: string;
}

const linkRow = z.object({
  id: z.string(),
  from_note_id: z.string(),
  target_raw: z.string(),
  to_note_id: z.string().nullable(),
  kind: z.string(),
});
const backlinkRow = z.object({
  note_id: z.string(),
  path: z.string(),
  title: z.string(),
  target_raw: z.string(),
  kind: z.string(),
  links: z.number().int(),
});
const tagRow = z.object({ note_id: z.string(), tag: z.string() });
const tagCountRow = z.object({ tag: z.string(), count: z.number().int() });
const idRowid = z.object({ id: z.string(), rowid: z.number().int() });
const searchRow = z.object({
  id: z.string(),
  path: z.string(),
  title: z.string(),
  snippet: z.string().nullable(),
});
const entityLinkRow = z.object({
  note_id: z.string(),
  entity_type: z.string(),
  entity_id: z.string(),
});
const countRow = z.object({ n: z.number().int() });

const CHUNK = 100;

function chunks<T>(items: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const marks = (n: number, group = '?'): string => Array.from({ length: n }, () => group).join(', ');

export function createNotesRepo(db: DbExecutor, clock: Clock) {
  const nowIso = (): string => clock.now().toISOString();

  async function rowidsOf(ids: readonly string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    for (const part of chunks(ids, 400)) {
      const rows = await db.select(
        `SELECT id, rowid FROM notes WHERE id IN (${marks(part.length)})`,
        part,
        idRowid,
      );
      for (const row of rows) map.set(row.id, row.rowid);
    }
    return map;
  }

  return {
    // ---- Notes -----------------------------------------------------------------------------

    async listAll(): Promise<NoteRecord[]> {
      const rows = await db.select(`SELECT ${NOTE_COLUMNS} FROM notes`, [], noteRowSchema);
      return rows.map(mapNote);
    },

    async getByPath(path: string): Promise<NoteRecord | undefined> {
      const row = await db.selectOne(
        `SELECT ${NOTE_COLUMNS} FROM notes WHERE path = ?`,
        [path],
        noteRowSchema,
      );
      return row ? mapNote(row) : undefined;
    },

    async getById(id: string): Promise<NoteRecord | undefined> {
      const row = await db.selectOne(
        `SELECT ${NOTE_COLUMNS} FROM notes WHERE id = ?`,
        [id],
        noteRowSchema,
      );
      return row ? mapNote(row) : undefined;
    },

    /** The mirror note of a goal / skill / skill tree. */
    async findMirror(entityType: string, entityId: string): Promise<NoteRecord | undefined> {
      const row = await db.selectOne(
        `SELECT ${NOTE_COLUMNS} FROM notes WHERE kind = 'entity_mirror' AND entity_type = ? AND entity_id = ?
          ORDER BY updated_at DESC LIMIT 1`,
        [entityType, entityId],
        noteRowSchema,
      );
      return row ? mapNote(row) : undefined;
    },

    async count(): Promise<number> {
      return (await db.selectOne('SELECT COUNT(*) AS n FROM notes', [], countRow))?.n ?? 0;
    },

    /** Inserts new notes and updates existing ones (matched by `id`). */
    async upsertMany(notes: readonly UpsertNote[]): Promise<void> {
      const now = nowIso();
      for (const part of chunks(notes)) {
        const params: (string | number | null)[] = [];
        for (const n of part) {
          params.push(
            n.id,
            n.path,
            n.title,
            n.kind,
            n.entityType,
            n.entityId,
            JSON.stringify(n.frontmatter),
            n.contentHash,
            n.wordCount,
            n.fileMtime,
            n.origin,
            now,
            now,
          );
        }
        await db.execute(
          `INSERT INTO notes (id, path, title, kind, entity_type, entity_id, frontmatter, content_hash,
                              word_count, file_mtime, origin, created_at, updated_at)
           VALUES ${marks(part.length, `(${marks(13)})`)}
           ON CONFLICT(id) DO UPDATE SET
             path = excluded.path, title = excluded.title, kind = excluded.kind,
             entity_type = excluded.entity_type, entity_id = excluded.entity_id,
             frontmatter = excluded.frontmatter, content_hash = excluded.content_hash,
             word_count = excluded.word_count, file_mtime = excluded.file_mtime,
             updated_at = excluded.updated_at`,
          params,
        );
      }
    },

    /**
     * Replaces links, tags and the full-text row of these notes. `searchBody` must already be
     * ё-folded (see `parseNote`).
     */
    async replaceDerived(batch: readonly DerivedNote[]): Promise<void> {
      for (const part of chunks(batch)) {
        const ids = part.map((n) => n.id);
        const rowids = await rowidsOf(ids);
        await db.execute(
          `DELETE FROM note_links WHERE from_note_id IN (${marks(ids.length)})`,
          ids,
        );
        await db.execute(`DELETE FROM note_tags WHERE note_id IN (${marks(ids.length)})`, ids);
        const known = ids.map((id) => rowids.get(id)).filter((v): v is number => v !== undefined);
        if (known.length > 0) {
          await db.execute(`DELETE FROM notes_fts WHERE rowid IN (${marks(known.length)})`, known);
        }

        const linkParams: (string | null)[] = [];
        let linkCount = 0;
        const tagParams: string[] = [];
        let tagCount = 0;
        const ftsParams: (string | number)[] = [];
        let ftsCount = 0;
        for (const note of part) {
          for (const link of note.links) {
            linkParams.push(link.id, note.id, link.targetRaw, link.toId, link.kind);
            linkCount += 1;
          }
          for (const tag of new Set(note.tags)) {
            tagParams.push(note.id, tag);
            tagCount += 1;
          }
          const rowid = rowids.get(note.id);
          if (rowid !== undefined) {
            ftsParams.push(rowid, note.path, note.title, note.searchBody);
            ftsCount += 1;
          }
        }
        for (const linkPart of chunks(
          Array.from({ length: linkCount }, (_, i) => i),
          150,
        )) {
          const slice = linkParams.slice((linkPart[0] ?? 0) * 5, ((linkPart.at(-1) ?? 0) + 1) * 5);
          await db.execute(
            `INSERT INTO note_links (id, from_note_id, target_raw, to_note_id, kind)
             VALUES ${marks(linkPart.length, `(${marks(5)})`)}`,
            slice,
          );
        }
        for (const tagPart of chunks(
          Array.from({ length: tagCount }, (_, i) => i),
          300,
        )) {
          const slice = tagParams.slice((tagPart[0] ?? 0) * 2, ((tagPart.at(-1) ?? 0) + 1) * 2);
          await db.execute(
            `INSERT OR IGNORE INTO note_tags (note_id, tag) VALUES ${marks(tagPart.length, '(?, ?)')}`,
            slice,
          );
        }
        for (const ftsPart of chunks(
          Array.from({ length: ftsCount }, (_, i) => i),
          50,
        )) {
          const slice = ftsParams.slice((ftsPart[0] ?? 0) * 4, ((ftsPart.at(-1) ?? 0) + 1) * 4);
          await db.execute(
            `INSERT INTO notes_fts (rowid, path, title, body) VALUES ${marks(ftsPart.length, '(?, ?, ?, ?)')}`,
            slice,
          );
        }
      }
    },

    /** Removes notes (links and tags cascade; links pointing at them become unresolved). */
    async deleteMany(ids: readonly string[]): Promise<void> {
      for (const part of chunks(ids, 200)) {
        const rowids = await rowidsOf(part);
        const known = [...rowids.values()];
        if (known.length > 0) {
          await db.execute(`DELETE FROM notes_fts WHERE rowid IN (${marks(known.length)})`, known);
        }
        await db.execute(
          `DELETE FROM entity_links WHERE from_type = 'note' AND from_id IN (${marks(part.length)})`,
          part,
        );
        await db.execute(`DELETE FROM notes WHERE id IN (${marks(part.length)})`, part);
      }
    },

    /** Records the file time seen on disk when the content did not change. */
    async touch(id: string, fileMtime: number): Promise<void> {
      await db.execute('UPDATE notes SET file_mtime = ? WHERE id = ?', [fileMtime, id]);
    },

    /** Moves a note to a new path / title without re-reading it. */
    async rename(id: string, path: string, title: string): Promise<void> {
      await db.execute('UPDATE notes SET path = ?, title = ?, updated_at = ? WHERE id = ?', [
        path,
        title,
        nowIso(),
        id,
      ]);
      const rowid = (await rowidsOf([id])).get(id);
      if (rowid !== undefined) {
        await db.execute('UPDATE notes_fts SET path = ?, title = ? WHERE rowid = ?', [
          path,
          title,
          rowid,
        ]);
      }
    },

    /** Forgets the whole index (the user switched to another vault). */
    async clear(): Promise<void> {
      await db.execute('DELETE FROM notes_fts');
      await db.execute("DELETE FROM entity_links WHERE from_type = 'note'");
      await db.execute('DELETE FROM notes');
    },

    // ---- Links -----------------------------------------------------------------------------

    async allLinks(): Promise<
      { id: string; fromId: string; targetRaw: string; toId: string | null; kind: string }[]
    > {
      const rows = await db.select(
        'SELECT id, from_note_id, target_raw, to_note_id, kind FROM note_links',
        [],
        linkRow,
      );
      return rows.map((r) => ({
        id: r.id,
        fromId: r.from_note_id,
        targetRaw: r.target_raw,
        toId: r.to_note_id,
        kind: r.kind,
      }));
    },

    async linksFrom(
      noteId: string,
    ): Promise<{ id: string; targetRaw: string; toId: string | null; kind: string }[]> {
      const rows = await db.select(
        'SELECT id, from_note_id, target_raw, to_note_id, kind FROM note_links WHERE from_note_id = ?',
        [noteId],
        linkRow,
      );
      return rows.map((r) => ({
        id: r.id,
        targetRaw: r.target_raw,
        toId: r.to_note_id,
        kind: r.kind,
      }));
    },

    /** Points links at the notes they resolve to now (`null` = unresolved). */
    async setLinkTargets(updates: readonly { id: string; toId: string | null }[]): Promise<void> {
      for (const part of chunks(updates, 150)) {
        const params: (string | null)[] = [];
        for (const u of part) params.push(u.id, u.toId);
        for (const u of part) params.push(u.id);
        await db.execute(
          `UPDATE note_links SET to_note_id = CASE id ${part.map(() => 'WHEN ? THEN ?').join(' ')} END
            WHERE id IN (${marks(part.length)})`,
          params,
        );
      }
    },

    /** Notes that link to `noteId`, one row per note. */
    async backlinks(noteId: string): Promise<BacklinkRow[]> {
      const rows = await db.select(
        `SELECT n.id AS note_id, n.path, n.title, MIN(l.target_raw) AS target_raw,
                MIN(l.kind) AS kind, COUNT(*) AS links
           FROM note_links l JOIN notes n ON n.id = l.from_note_id
          WHERE l.to_note_id = ? AND l.from_note_id != ?
          GROUP BY n.id
          ORDER BY n.title`,
        [noteId, noteId],
        backlinkRow,
      );
      return rows.map((r) => ({
        noteId: r.note_id,
        path: r.path,
        title: r.title,
        targetRaw: r.target_raw,
        kind: r.kind,
        links: r.links,
      }));
    },

    // ---- Tags ------------------------------------------------------------------------------

    async tagsOf(noteId: string): Promise<string[]> {
      const rows = await db.select(
        'SELECT note_id, tag FROM note_tags WHERE note_id = ? ORDER BY tag',
        [noteId],
        tagRow,
      );
      return rows.map((r) => r.tag);
    },

    async allTags(): Promise<{ note_id: string; tag: string }[]> {
      return db.select('SELECT note_id, tag FROM note_tags', [], tagRow);
    },

    async tagCounts(): Promise<{ tag: string; count: number }[]> {
      return db.select(
        'SELECT tag, COUNT(*) AS count FROM note_tags GROUP BY tag ORDER BY count DESC, tag',
        [],
        tagCountRow,
      );
    },

    // ---- Search ----------------------------------------------------------------------------

    /** Full-text search; `match` comes from `buildFtsQuery`. Titles weigh more than bodies. */
    async search(match: string, limit = 30): Promise<SearchHit[]> {
      const rows = await db.select(
        `SELECT n.id, n.path, n.title,
                snippet(notes_fts, 2, '<mark>', '</mark>', '…', 14) AS snippet
           FROM notes_fts JOIN notes n ON n.rowid = notes_fts.rowid
          WHERE notes_fts MATCH ?
          ORDER BY bm25(notes_fts, 0.5, 8.0, 1.0)
          LIMIT ?`,
        [match, limit],
        searchRow,
      );
      return rows.map((r) => ({
        id: r.id,
        path: r.path,
        title: r.title,
        snippet: r.snippet ?? '',
      }));
    },

    // ---- Entity links (note ↔ goal / skill) -----------------------------------------------------

    /** Replaces the "this note mentions that entity" rows of one note. */
    async setMentions(
      noteId: string,
      entities: readonly { type: string; id: string }[],
    ): Promise<void> {
      await db.execute(
        "DELETE FROM entity_links WHERE from_type = 'note' AND from_id = ? AND relation = 'mention'",
        [noteId],
      );
      for (const part of chunks(entities, 100)) {
        const params: string[] = [];
        for (const e of part) params.push(crypto.randomUUID(), noteId, e.type, e.id);
        await db.execute(
          `INSERT INTO entity_links (id, from_type, from_id, to_type, to_id, relation)
           VALUES ${marks(part.length, "(?, 'note', ?, ?, ?, 'mention')")}`,
          params,
        );
      }
    },

    /** Notes that mention an entity (its mirror note excluded). */
    async notesMentioning(entityType: string, entityId: string): Promise<NoteRecord[]> {
      const rows = await db.select(
        `SELECT ${NOTE_COLUMNS.split(', ')
          .map((c) => `n.${c}`)
          .join(', ')}
           FROM entity_links e JOIN notes n ON n.id = e.from_id
          WHERE e.from_type = 'note' AND e.to_type = ? AND e.to_id = ? AND e.relation = 'mention'
          ORDER BY n.updated_at DESC`,
        [entityType, entityId],
        noteRowSchema,
      );
      return rows.map(mapNote);
    },

    /** Entities a note mentions. */
    async mentionsOf(noteId: string): Promise<{ type: string; id: string }[]> {
      const rows = await db.select(
        `SELECT from_id AS note_id, to_type AS entity_type, to_id AS entity_id
           FROM entity_links WHERE from_type = 'note' AND from_id = ? AND relation = 'mention'`,
        [noteId],
        entityLinkRow,
      );
      return rows.map((r) => ({ type: r.entity_type, id: r.entity_id }));
    },

    async allMentions(): Promise<{ noteId: string; entityType: string; entityId: string }[]> {
      const rows = await db.select(
        `SELECT from_id AS note_id, to_type AS entity_type, to_id AS entity_id
           FROM entity_links WHERE from_type = 'note' AND relation = 'mention'`,
        [],
        entityLinkRow,
      );
      return rows.map((r) => ({
        noteId: r.note_id,
        entityType: r.entity_type,
        entityId: r.entity_id,
      }));
    },
  };
}

export type NotesRepo = ReturnType<typeof createNotesRepo>;
