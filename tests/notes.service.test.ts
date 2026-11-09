import { describe, expect, it, vi } from 'vitest';
import { hashText } from '@/domain/notes/hash';
import { VaultError } from '@/services/vault/vaultFs';
import { createNotesHarness } from './utils/notesHarness';

const OBSIDIAN = {
  'vault.mode': 'obsidian',
  'vault.path': 'C:/Users/me/Vault',
  'vault.app_folder': 'LifeLikeGame',
} as const;

function paths(h: { index: { allRecords(): { path: string }[] } }): string[] {
  return h.index
    .allRecords()
    .map((r) => r.path)
    .sort();
}

describe('first scan', () => {
  it('indexes notes with links, tags, aliases and a searchable body', async () => {
    const h = createNotesHarness({
      'Alpha.md':
        '---\naliases: [Альфа]\ntags: [t1]\n---\nSee [[Beta]] and #inline and [[Missing]].\n',
      'Beta.md': 'Ёжик в тумане. Backlink: [[Alpha]]',
      'sub/Gamma.md': '[[альфа]]',
      'pic.png': 'binary',
    });
    await h.openVault();
    expect(paths(h)).toEqual(['Alpha.md', 'Beta.md', 'sub/Gamma.md']);

    const alpha = h.index.recordByPath('Alpha.md');
    expect(alpha?.origin).toBe('import');
    expect(await h.repos.notes.tagsOf(alpha?.id ?? '')).toEqual(['inline', 't1']);

    const links = await h.repos.notes.allLinks();
    const from = (name: string) => links.filter((l) => l.fromId === h.index.recordByPath(name)?.id);
    const beta = h.index.recordByPath('Beta.md');
    expect(from('Alpha.md').find((l) => l.targetRaw === 'Beta')?.toId).toBe(beta?.id);
    expect(from('Alpha.md').find((l) => l.targetRaw === 'Missing')?.toId).toBeNull();
    // [[альфа]] resolves through the alias.
    expect(from('sub/Gamma.md')[0]?.toId).toBe(alpha?.id);

    const back = await h.notes.backlinks('Alpha.md');
    expect(back.map((b) => b.path).sort()).toEqual(['Beta.md', 'sub/Gamma.md']);
  });

  it('finds ё with е and е with ё', async () => {
    const h = createNotesHarness({ 'a.md': 'Ёжик в тумане', 'b.md': 'Просто елка' });
    await h.openVault();
    expect((await h.notes.search('ежик')).map((x) => x.path)).toEqual(['a.md']);
    expect((await h.notes.search('ёлка')).map((x) => x.path)).toEqual(['b.md']);
    expect((await h.notes.search('тум')).map((x) => x.path)).toEqual(['a.md']);
    expect(await h.notes.search('ничего-такого')).toEqual([]);
  });

  it('is incremental: an unchanged vault reads nothing the second time', async () => {
    const h = createNotesHarness({ 'a.md': 'one', 'b.md': 'two' });
    await h.openVault();
    const read = vi.spyOn(h.fs, 'readMany');
    const summary = await h.index.syncAll();
    expect(read).not.toHaveBeenCalled();
    expect(summary).toEqual({ added: 0, updated: 0, removed: 0, renamed: 0 });

    h.fs.externalWrite('a.md', 'changed');
    const again = await h.index.syncAll();
    expect(again.updated).toBe(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]?.[0]).toEqual(['a.md']);
  });

  it('removes notes whose files are gone', async () => {
    const h = createNotesHarness({ 'a.md': 'one', 'b.md': 'two [[a]]' });
    await h.openVault();
    h.fs.externalDelete('a.md');
    await h.index.syncAll();
    expect(paths(h)).toEqual(['b.md']);
    expect((await h.repos.notes.allLinks())[0]?.toId).toBeNull();
  });

  it('does not count an imported vault as written notes', async () => {
    const h = createNotesHarness(
      Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => [`n${i}.md`, `note ${i} words words`]),
      ),
    );
    await h.openVault();
    expect(await h.repos.facts.notes()).toEqual([]);
    await h.notes.createNote({ title: 'Mine', content: 'hello there' });
    expect(await h.repos.facts.notes()).toHaveLength(1);
  });
});

describe('creating and saving', () => {
  it('creates notes in the notes folder with free names and emits events', async () => {
    const h = createNotesHarness();
    await h.openVault();
    const a = await h.notes.createNote({ title: 'Идея: «тест»?' });
    const b = await h.notes.createNote({ title: 'Идея: «тест»?' });
    expect(a.path).toBe('Notes/Идея «тест».md');
    expect(b.path).toBe('Notes/Идея «тест» (2).md');
    expect(h.eventsOf('note.created')).toHaveLength(2);
    expect(h.fs.files()).toContain('Notes/Идея «тест».md');
  });

  it('saves, re-indexes and updates backlinks; the watcher echo of its own write is ignored', async () => {
    const h = createNotesHarness({ 'Notes/Target.md': 'target' });
    await h.openVault();
    await h.fs.watchStart();
    const other = await h.notes.createNote({ title: 'Other' });
    const saved = await h.notes.saveNote(other.path, 'Link to [[Target]] #fresh');
    expect(saved.noteId).toBe(other.id);
    expect((await h.notes.backlinks('Notes/Target.md')).map((b) => b.path)).toEqual([other.path]);
    expect(await h.repos.notes.tagsOf(other.id)).toEqual(['fresh']);
    expect(h.eventsOf('note.saved').at(-1)).toMatchObject({ path: other.path, words: 4 });

    // The file system reports our own write: it must not look like an external edit.
    h.fs.emit([{ path: other.path, state: 'present' }]);
    await h.index.applyChanges([{ path: other.path, state: 'present' }]);
    expect(h.eventsOf('note.external_change')).toHaveLength(0);
  });

  it('refuses to overwrite a file that changed on disk since it was loaded', async () => {
    const h = createNotesHarness({ 'Notes/a.md': 'v1' });
    await h.openVault();
    const loaded = await h.notes.readNote('Notes/a.md');
    h.fs.externalWrite('Notes/a.md', 'external');
    await expect(h.notes.saveNote('Notes/a.md', 'mine', loaded.mtime)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(h.fs.text('Notes/a.md')).toBe('external');
  });
});

describe('renaming, moving and deleting', () => {
  const seed = {
    'Notes/Old.md': 'old note',
    'Notes/A.md': 'see [[Old]] and [[Old#Part|text]] and ![[Old]]',
    'Notes/B.md': 'path style [[Notes/Old]] and unrelated [[A]]',
    'Notes/C.md': '[md](Old.md)',
  };

  it('renames the file and rewrites links across all notes', async () => {
    const h = createNotesHarness(seed);
    await h.openVault();
    const result = await h.notes.renameNote('Notes/Old.md', 'New one');
    expect(result.path).toBe('Notes/New one.md');
    expect(result.updatedFiles).toBe(3);
    expect(h.fs.text('Notes/A.md')).toBe(
      'see [[New one]] and [[New one#Part|text]] and ![[New one]]',
    );
    expect(h.fs.text('Notes/B.md')).toBe('path style [[Notes/New one]] and unrelated [[A]]');
    expect(h.fs.text('Notes/C.md')).toBe('[md](New%20one.md)');
    expect(h.fs.files()).not.toContain('Notes/Old.md');
    // Backlinks are correct after the rename.
    const back = await h.notes.backlinks('Notes/New one.md');
    expect(back.map((b) => b.path).sort()).toEqual(['Notes/A.md', 'Notes/B.md', 'Notes/C.md']);
    expect(h.index.recordByPath('Notes/New one.md')?.title).toBe('New one');
    expect((await h.notes.search('old')).map((x) => x.path)).toEqual(['Notes/New one.md']);
  });

  it('moves a note and keeps name-style links as they are', async () => {
    const h = createNotesHarness(seed);
    await h.openVault();
    const result = await h.notes.moveNote('Notes/Old.md', 'Notes/Archive');
    expect(result.path).toBe('Notes/Archive/Old.md');
    expect(h.fs.text('Notes/A.md')).toBe(seed['Notes/A.md']);
    expect(h.fs.text('Notes/B.md')).toBe('path style [[Notes/Archive/Old]] and unrelated [[A]]');
    expect((await h.notes.backlinks('Notes/Archive/Old.md')).length).toBe(3);
  });

  it('renames a folder and updates the index and path links', async () => {
    const h = createNotesHarness({
      'Notes/Dir/X.md': 'x',
      'Notes/Dir/Y.md': 'y [[X]]',
      'Notes/Z.md': '[[Notes/Dir/X]]',
    });
    await h.openVault();
    const result = await h.notes.renameFolder('Notes/Dir', 'Renamed');
    expect(result.path).toBe('Notes/Renamed');
    expect(paths(h)).toEqual(['Notes/Renamed/X.md', 'Notes/Renamed/Y.md', 'Notes/Z.md']);
    expect(h.fs.text('Notes/Z.md')).toBe('[[Notes/Renamed/X]]');
    expect((await h.notes.backlinks('Notes/Renamed/X.md')).map((b) => b.path).sort()).toEqual([
      'Notes/Renamed/Y.md',
      'Notes/Z.md',
    ]);
  });

  it('moves a deleted note to the trash instead of erasing it', async () => {
    const h = createNotesHarness({ 'Notes/a.md': 'keep me', 'Notes/b.md': '[[a]]' });
    await h.openVault();
    await h.notes.deleteNote('Notes/a.md');
    expect(paths(h)).toEqual(['Notes/b.md']);
    expect(
      h.fs
        .files()
        .filter((p) => p.includes('.trash/'))
        .map((p) => h.fs.text(p)),
    ).toEqual(['keep me']);
    expect(h.eventsOf('note.deleted')).toHaveLength(1);
    expect((await h.repos.notes.allLinks())[0]?.toId).toBeNull();
  });

  it('asks before touching files outside the app folder in an Obsidian vault', async () => {
    const h = createNotesHarness(
      {
        'LifeLikeGame/Notes/Target.md': 'target',
        'Personal/Diary.md': 'I wrote [[Target]] today',
        'LifeLikeGame/Notes/Inside.md': '[[Target]]',
      },
      OBSIDIAN,
    );
    await h.openVault();
    expect(await h.notes.previewRename('LifeLikeGame/Notes/Target.md')).toEqual({
      inside: 1,
      outside: 1,
    });

    const declined = await h.notes.renameNote('LifeLikeGame/Notes/Target.md', 'Renamed');
    expect(declined).toMatchObject({ updatedFiles: 1, skippedOutside: 1 });
    expect(h.fs.text('Personal/Diary.md')).toBe('I wrote [[Target]] today');
    expect(h.fs.text('LifeLikeGame/Notes/Inside.md')).toBe('[[Renamed]]');

    await h.notes.renameNote('LifeLikeGame/Notes/Renamed.md', 'Again', { updateOutside: true });
    // The outside note still pointed at the old name, which no longer resolves: nothing to rewrite.
    expect(h.fs.text('Personal/Diary.md')).toBe('I wrote [[Target]] today');
  });

  it('rewrites outside files when the user confirmed', async () => {
    const h = createNotesHarness(
      { 'LifeLikeGame/Notes/Target.md': 't', 'Personal/Diary.md': 'see [[Target]]' },
      OBSIDIAN,
    );
    await h.openVault();
    const result = await h.notes.renameNote('LifeLikeGame/Notes/Target.md', 'Renamed', {
      updateOutside: true,
    });
    expect(result).toMatchObject({ updatedFiles: 1, skippedOutside: 0 });
    expect(h.fs.text('Personal/Diary.md')).toBe('see [[Renamed]]');
    expect(
      h.fs.log.some((e) => e.op === 'rewrite_external' && e.path === 'Personal/Diary.md'),
    ).toBe(true);
  });
});

describe('external edits (watcher)', () => {
  it('picks up edits, creations and deletions made by another program', async () => {
    const h = createNotesHarness({ 'a.md': 'one' });
    await h.openVault();
    await h.index.watch();

    h.fs.externalWrite('a.md', 'two [[b]]');
    h.fs.externalWrite('b.md', 'new');
    await vi.waitFor(() => {
      expect(paths(h)).toEqual(['a.md', 'b.md']);
    });
    await vi.waitFor(async () => {
      expect((await h.notes.backlinks('b.md')).length).toBe(1);
    });
    expect(h.index.recordByPath('b.md')?.origin).toBe('external');
    expect(h.eventsOf('note.external_change').map((e) => e.path)).toContain('a.md');

    h.fs.externalDelete('b.md');
    await vi.waitFor(() => {
      expect(paths(h)).toEqual(['a.md']);
    });
  });

  it('recognises a rename made outside by its content and keeps the note id', async () => {
    const h = createNotesHarness({ 'a.md': 'same content here', 'x.md': '[[a]]' });
    await h.openVault();
    await h.index.watch();
    const id = h.index.recordByPath('a.md')?.id;
    h.fs.externalRename('a.md', 'renamed.md');
    await vi.waitFor(() => {
      expect(h.index.recordByPath('renamed.md')?.id).toBe(id);
    });
    expect(paths(h)).toEqual(['renamed.md', 'x.md']);
  });

  it('ignores .obsidian, .trash and temp files', async () => {
    const h = createNotesHarness({ 'a.md': 'one' });
    await h.openVault();
    await h.index.watch();
    h.fs.externalWrite('.obsidian/workspace.md', 'x');
    h.fs.externalWrite('.trash/old.md', 'x');
    await h.index.applyChanges([
      { path: '.obsidian/workspace.md', state: 'present' },
      { path: 'x/.a.md.llg-tmp-1', state: 'present' },
    ]);
    expect(paths(h)).toEqual(['a.md']);
  });
});

describe('Obsidian vault safety', () => {
  it('never writes outside the app folder', async () => {
    const h = createNotesHarness(
      {
        'Personal/Diary.md': 'private [[Idea]]',
        'Personal/Sub/Plan.md': 'plan',
        '.obsidian/app.json': '{}',
        'Root.md': 'root',
      },
      OBSIDIAN,
    );
    const snapshot = () =>
      h.fs
        .files()
        .filter((p) => !p.startsWith('LifeLikeGame/'))
        .map((p) => [p, h.fs.text(p)]);
    const before = snapshot();
    await h.openVault();

    const note = await h.notes.createNote({ title: 'Idea' });
    await h.notes.saveNote(note.path, 'link to [[Diary]]');
    await h.notes.renameNote(note.path, 'Idea 2');
    await h.notes.openDaily('2026-11-09');
    await h.notes.createFolder('LifeLikeGame/Notes/Sub');
    await h.notes.deleteNote('LifeLikeGame/Notes/Idea 2.md');

    expect(h.fs.log.length).toBeGreaterThan(3);
    for (const entry of h.fs.log) {
      expect(entry.path.startsWith('LifeLikeGame'), `${entry.op} ${entry.path}`).toBe(true);
    }
    expect(snapshot()).toEqual(before);

    // The guard itself says no.
    await expect(h.notes.saveNote('Personal/Diary.md', 'overwritten')).rejects.toBeInstanceOf(
      VaultError,
    );
    await expect(h.fs.write('Personal/Diary.md', 'x')).rejects.toMatchObject({ code: 'read_only' });
    await expect(h.fs.write('../escape.md', 'x')).rejects.toMatchObject({ code: 'invalid_path' });
    await expect(h.fs.mkdir('Personal/New')).rejects.toMatchObject({ code: 'read_only' });
    expect(snapshot()).toEqual(before);
  });

  it('reads the rest of the vault for search, links and the graph scope', async () => {
    const h = createNotesHarness(
      { 'Personal/Diary.md': 'rare diary word', 'LifeLikeGame/Notes/Mine.md': 'links [[Diary]]' },
      OBSIDIAN,
    );
    await h.openVault();
    expect((await h.notes.search('diary')).map((x) => x.path).sort()).toEqual([
      'LifeLikeGame/Notes/Mine.md',
      'Personal/Diary.md',
    ]);
    expect((await h.notes.backlinks('Personal/Diary.md')).map((b) => b.path)).toEqual([
      'LifeLikeGame/Notes/Mine.md',
    ]);
    expect(h.notes.isWritable('Personal/Diary.md')).toBe(false);
    expect(h.notes.isWritable('LifeLikeGame/Notes/Mine.md')).toBe(true);
    const base = {
      showOrphans: true,
      showTasks: false,
      showTags: false,
      showAttachments: false,
      showEntities: true,
    };
    const app = await h.notes.graph({ ...base, scope: 'app_folder' });
    const all = await h.notes.graph({ ...base, scope: 'entire_vault' });
    expect(app.nodes.map((n) => n.label)).toEqual(['Mine']);
    expect(all.nodes.map((n) => n.label).sort()).toEqual(['Diary', 'Mine']);
    expect(all.edges).toHaveLength(1);
  });
});

describe('daily notes', () => {
  it("creates today's note from the template once", async () => {
    const h = createNotesHarness(
      {
        'Templates/Daily.md': '# {{date}}\n\n{{tasks_today}}\n',
      },
      { 'vault.daily_template': 'Templates/Daily.md' },
    );
    await h.openVault();
    const first = await h.notes.openDaily('2026-11-09');
    expect(first).toEqual({ path: 'Journal/2026-11-09.md', created: true });
    expect(h.fs.text(first.path)).toBe('# 2026-11-09\n\n\n');
    expect(h.index.recordByPath(first.path)?.kind).toBe('daily');
    const second = await h.notes.openDaily('2026-11-09');
    expect(second.created).toBe(false);
  });

  it('uses the built-in template when none is configured', async () => {
    const h = createNotesHarness();
    await h.openVault();
    const { path } = await h.notes.openDaily('2026-11-10');
    expect(h.fs.text(path)).toContain('2026-11-10');
  });

  it('appends a time-stamped line to the note of the day, creating it when missing', async () => {
    const h = createNotesHarness({}, { 'vault.daily_template': null });
    await h.openVault();
    const first = await h.notes.appendToDaily('first thought', '2026-11-09');
    expect(first?.path).toBe('Journal/2026-11-09.md');
    const second = await h.notes.appendToDaily('line one\nline two', '2026-11-09');
    const text = h.fs.text(second?.path ?? '');
    // The template is still there, new lines go after it, a multi-line text is one list item.
    expect(text).toContain('2026-11-09');
    expect(text).toMatch(/- \d\d:\d\d first thought\n/);
    expect(text).toMatch(/- \d\d:\d\d line one\n {2}line two\n$/);
    expect(h.index.recordByPath('Journal/2026-11-09.md')?.kind).toBe('daily');
  });

  it('ignores an empty quick note', async () => {
    const h = createNotesHarness();
    await h.openVault();
    expect(await h.notes.appendToDaily('   \n ', '2026-11-09')).toBeUndefined();
    expect(h.fs.text('Journal/2026-11-09.md')).toBeUndefined();
  });

  it('daily notes do not count as written notes', async () => {
    const h = createNotesHarness();
    await h.openVault();
    await h.notes.openDaily('2026-11-09');
    expect(await h.repos.facts.notes()).toEqual([]);
  });
});

describe('attachments and templates', () => {
  it('saves attachments into the attachments folder with free names', async () => {
    const h = createNotesHarness();
    await h.openVault();
    const a = await h.notes.saveAttachment('Pasted image.PNG', new Uint8Array([1, 2]));
    const b = await h.notes.saveAttachment('Pasted image.PNG', new Uint8Array([3]));
    expect(a.path).toBe('Attachments/Pasted image.png');
    expect(b.path).toBe('Attachments/Pasted image (2).png');
    const read = await h.notes.readAttachment('Pasted image.png', 'Notes/x.md');
    expect(read && Array.from(read.bytes)).toEqual([1, 2]);
  });

  it('creates a note from a template', async () => {
    const h = createNotesHarness({ 'Templates/Meeting.md': '# {{title}} — {{date}}' });
    await h.openVault();
    expect(h.notes.listTemplates().map((t) => t.title)).toEqual(['Meeting']);
    const created = await h.notes.createFromTemplate('Templates/Meeting.md', 'Standup');
    expect(h.fs.text(created.path)).toBe('# Standup — 2026-11-07');
  });
});

describe('link autocompletion data', () => {
  it('offers notes, aliases and shortest paths for duplicates', async () => {
    const h = createNotesHarness({
      'A/Same.md': 'x',
      'B/Same.md': 'y',
      'Unique.md': '---\naliases: [Другое имя]\n---\n',
    });
    await h.openVault();
    const targets = h.notes.linkTargets();
    expect(
      targets
        .filter((t) => t.label === 'Same')
        .map((t) => t.insert)
        .sort(),
    ).toEqual(['A/Same', 'B/Same']);
    expect(targets.find((t) => t.label === 'Другое имя')).toMatchObject({
      kind: 'alias',
      insert: 'Unique|Другое имя',
    });
    expect(targets.find((t) => t.label === 'Unique')?.insert).toBe('Unique');
  });

  it('finds unlinked mentions', async () => {
    const h = createNotesHarness({
      'Python.md': 'a language',
      'Linked.md': 'I use [[Python]]',
      'Plain.md': 'I also like python a lot',
    });
    await h.openVault();
    const mentions = await h.notes.unlinkedMentions('Python.md');
    expect(mentions.map((m) => m.path)).toEqual(['Plain.md']);
  });
});

describe('performance', () => {
  it('indexes 5,000 notes in under 10 s and searches them in under 100 ms', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 5000; i += 1) {
      files[`Notes/Folder ${i % 40}/Note ${i}.md`] =
        `---\ntags: [t${i % 25}]\n---\n# Note ${i}\nSome text about topic${i % 50} with [[Note ${(i + 1) % 5000}]] and [[Note ${(i * 7) % 5000}]] #tag${i % 10}. Ёжик ${i}.\n`;
    }
    const h = createNotesHarness(files);
    const started = performance.now();
    await h.openVault();
    const scanMs = performance.now() - started;
    expect(h.index.allRecords()).toHaveLength(5000);
    console.info(`[perf] first scan of 5000 notes: ${Math.round(scanMs)} ms`);
    expect(scanMs).toBeLessThan(10_000);

    const t0 = performance.now();
    const hits = await h.notes.search('topic7');
    const searchMs = performance.now() - t0;
    expect(hits).toHaveLength(30);
    expect(searchMs).toBeLessThan(100);

    const resolved = (await h.repos.notes.allLinks()).filter((l) => l.toId !== null).length;
    expect(resolved).toBe(10_000);

    const incremental = performance.now();
    await h.index.syncAll();
    expect(performance.now() - incremental).toBeLessThan(2000);
    expect(hashText('x')).toBeTruthy();
  }, 60_000);
});
