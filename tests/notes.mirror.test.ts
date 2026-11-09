import { describe, expect, it } from 'vitest';
import { splitFrontmatter } from '@/domain/notes/frontmatter';
import { MIRROR_BEGIN, MIRROR_END } from '@/domain/notes/mirror';
import { createNotesHarness, type NotesHarness } from './utils/notesHarness';

const OBSIDIAN = {
  'vault.mode': 'obsidian',
  'vault.path': 'C:/Vault',
  'vault.app_folder': 'LifeLikeGame',
} as const;

async function setup(files: Record<string, string> = {}, settings = {}): Promise<NotesHarness> {
  const h = createNotesHarness(files, settings);
  await h.openVault();
  await h.index.watch();
  h.mirror.start();
  return h;
}

async function goalWithMilestones(h: NotesHarness) {
  const goal = await h.goals.createGoal({
    title: 'Learn Rust',
    why: 'To build things',
    targetDate: '2027-01-01',
  });
  const m1 = await h.goals.createMilestone(goal.id, { title: 'Ownership' });
  const m2 = await h.goals.createMilestone(goal.id, { title: 'Traits' });
  return { goal, m1, m2 };
}

function frontmatterOf(h: NotesHarness, path: string) {
  return splitFrontmatter(h.fs.text(path) ?? '').data;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

describe('goal mirror notes', () => {
  it('writes a mirror note with app-owned frontmatter and a generated zone', async () => {
    const h = await setup();
    const { goal, m1 } = await goalWithMilestones(h);
    await h.mirror.flush();

    const path = 'Goals/Learn Rust.md';
    const text = h.fs.text(path) ?? '';
    expect(frontmatterOf(h, path)).toMatchObject({
      llg_id: goal.id,
      llg_type: 'goal',
      status: 'active',
      progress: 0,
      target_date: '2027-01-01',
      tags: ['llg/goal'],
    });
    expect(text).toContain(MIRROR_BEGIN);
    expect(text).toContain(MIRROR_END);
    expect(text).toContain('> [!quote] Why');
    expect(text).toContain(`- [ ] Ownership ^llg-${m1.id}`);
    expect((await h.repos.goals.get(goal.id))?.notePath).toBe(path);
    expect(h.index.recordByPath(path)).toMatchObject({
      kind: 'entity_mirror',
      entityType: 'goal',
      entityId: goal.id,
    });
  });

  it('keeps the user zone and unknown frontmatter, and writes nothing when nothing changed', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    const path = 'Goals/Learn Rust.md';

    // The user writes below the end marker and adds their own property and tag in Obsidian.
    const edited = (h.fs.text(path) ?? '')
      .replace('tags:\n  - llg/goal', 'tags:\n  - llg/goal\n  - mine\nmood: calm')
      .concat('\nMy private thoughts [[Elsewhere]]\n');
    h.fs.externalWrite(path, edited);
    await h.index.applyChanges([{ path, state: 'present' }]);
    await h.mirror.flush();

    await h.goals.updateGoal(goal.id, { why: 'A new reason' });
    await h.mirror.flush();
    const after = h.fs.text(path) ?? '';
    expect(after).toContain('A new reason');
    expect(after).toContain('My private thoughts [[Elsewhere]]');
    expect(frontmatterOf(h, path)).toMatchObject({ mood: 'calm', tags: ['llg/goal', 'mine'] });

    const writes = h.fs.log.filter((e) => e.op === 'write').length;
    await h.mirror.flush();
    expect(h.fs.log.filter((e) => e.op === 'write').length).toBe(writes);
  });

  it('updates progress as milestones change', async () => {
    const h = await setup();
    const { goal, m1 } = await goalWithMilestones(h);
    await h.goals.updateGoal(goal.id, { progressMode: 'milestones' });
    await h.goals.completeMilestone(m1.id);
    await h.mirror.flush();
    const path = 'Goals/Learn Rust.md';
    expect(frontmatterOf(h, path).progress).toBe(50);
    expect(h.fs.text(path)).toContain(`- [x] Ownership ^llg-${m1.id}`);
  });

  it('applies a status and a date edited in Obsidian to the goal', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    const path = 'Goals/Learn Rust.md';
    h.fs.externalWrite(
      path,
      (h.fs.text(path) ?? '')
        .replace('status: active', 'status: paused')
        .replace('target_date: 2027-01-01', 'target_date: 2027-03-05'),
    );
    await h.index.applyChanges([{ path, state: 'present' }]);
    await settle();
    expect(await h.repos.goals.get(goal.id)).toMatchObject({
      status: 'paused',
      targetDate: '2027-03-05',
    });
    await h.mirror.flush();
    expect(frontmatterOf(h, path)).toMatchObject({ status: 'paused', target_date: '2027-03-05' });
  });

  it('completes the goal (with XP) when status: completed is set in Obsidian', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    const path = 'Goals/Learn Rust.md';
    h.fs.externalWrite(
      path,
      (h.fs.text(path) ?? '').replace('status: active', 'status: completed'),
    );
    await h.index.applyChanges([{ path, state: 'present' }]);
    await settle();
    expect((await h.repos.goals.get(goal.id))?.status).toBe('completed');
    expect(h.eventsOf('goal.completed')).toHaveLength(1);
  });

  it('turns a ticked milestone checkbox into a completed milestone, and back', async () => {
    const h = await setup();
    const { m1 } = await goalWithMilestones(h);
    await h.mirror.flush();
    const path = 'Goals/Learn Rust.md';
    h.fs.externalWrite(path, (h.fs.text(path) ?? '').replace('- [ ] Ownership', '- [x] Ownership'));
    await h.index.applyChanges([{ path, state: 'present' }]);
    await settle();
    expect((await h.repos.goals.getMilestone(m1.id))?.status).toBe('done');
    await h.mirror.flush();
    h.fs.externalWrite(path, (h.fs.text(path) ?? '').replace('- [x] Ownership', '- [ ] Ownership'));
    await h.index.applyChanges([{ path, state: 'present' }]);
    await settle();
    expect((await h.repos.goals.getMilestone(m1.id))?.status).toBe('open');
  });

  it('sets manual progress from the frontmatter, but ignores progress of other modes', async () => {
    const h = await setup();
    const manual = await h.goals.createGoal({
      title: 'Manual',
      progressMode: 'manual',
      manualProgress: 0.1,
    });
    const auto = await h.goals.createGoal({ title: 'Auto' });
    await h.mirror.flush();
    h.fs.externalWrite(
      'Goals/Manual.md',
      (h.fs.text('Goals/Manual.md') ?? '').replace('progress: 10', 'progress: 60'),
    );
    h.fs.externalWrite(
      'Goals/Auto.md',
      (h.fs.text('Goals/Auto.md') ?? '').replace('progress: 0', 'progress: 90'),
    );
    await h.index.applyChanges([
      { path: 'Goals/Manual.md', state: 'present' },
      { path: 'Goals/Auto.md', state: 'present' },
    ]);
    await settle();
    expect((await h.repos.goals.get(manual.id))?.manualProgress).toBeCloseTo(0.6);
    expect((await h.repos.goals.get(auto.id))?.manualProgress).toBeNull();
    await h.mirror.flush();
    expect(frontmatterOf(h, 'Goals/Auto.md').progress).toBe(0); // overwritten by the app
  });

  it('recreates a mirror deleted outside the app and does not delete the goal', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    const path = 'Goals/Learn Rust.md';
    h.fs.externalDelete(path);
    await h.index.applyChanges([{ path, state: 'missing' }]);
    await h.mirror.flush();
    expect(h.fs.text(path)).toContain(MIRROR_BEGIN);
    expect((await h.repos.goals.get(goal.id))?.deletedAt).toBeNull();
    expect(h.eventsOf('mirror.recreated')).toHaveLength(1);
  });

  it('finds a mirror that was renamed or moved outside by its llg_id', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    h.fs.externalRename('Goals/Learn Rust.md', 'Projects/Rust.md');
    await h.index.applyChanges([
      { path: 'Goals/Learn Rust.md', state: 'missing' },
      { path: 'Projects/Rust.md', state: 'present' },
    ]);
    await h.mirror.flush();
    expect((await h.repos.goals.get(goal.id))?.notePath).toBe('Projects/Rust.md');
    expect(h.fs.files().filter((p) => p.startsWith('Goals/'))).toEqual([]);
  });

  it('renames the note and fixes links when the goal is renamed in the app', async () => {
    const h = await setup({ 'Notes/Plan.md': 'I follow [[Learn Rust]] closely' });
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    await h.goals.updateGoal(goal.id, { title: 'Master Rust' });
    await h.mirror.flush();
    expect(h.fs.files()).toContain('Goals/Master Rust.md');
    expect(h.fs.files()).not.toContain('Goals/Learn Rust.md');
    expect(h.fs.text('Notes/Plan.md')).toBe('I follow [[Master Rust]] closely');
    expect((await h.repos.goals.get(goal.id))?.notePath).toBe('Goals/Master Rust.md');
  });

  it('does not rename a note the user renamed themselves', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    h.fs.externalRename('Goals/Learn Rust.md', 'Goals/My Rust.md');
    await h.index.applyChanges([
      { path: 'Goals/Learn Rust.md', state: 'missing' },
      { path: 'Goals/My Rust.md', state: 'present' },
    ]);
    await h.goals.updateGoal(goal.id, { title: 'Master Rust' });
    await h.mirror.flush();
    expect(h.fs.files()).toContain('Goals/My Rust.md');
    expect(h.fs.files()).not.toContain('Goals/Master Rust.md');
    expect(frontmatterOf(h, 'Goals/My Rust.md').title).toBe('Master Rust');
  });

  it('moves the note to the trash when the goal is deleted', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    await h.goals.deleteGoal(goal.id);
    await h.mirror.flush();
    expect(h.fs.files().filter((p) => p.startsWith('Goals/'))).toEqual([]);
    expect(h.fs.files().some((p) => p.includes('.trash/'))).toBe(true);
    expect((await h.repos.goals.get(goal.id))?.notePath).toBeNull();
  });

  it('shows who mentions a goal: notes linking to its mirror', async () => {
    const h = await setup();
    const { goal } = await goalWithMilestones(h);
    await h.mirror.flush();
    const note = await h.notes.createNote({ title: 'Journal entry' });
    await h.notes.saveNote(note.path, 'Worked on [[Learn Rust]] today');
    expect((await h.repos.notes.notesMentioning('goal', goal.id)).map((n) => n.path)).toEqual([
      note.path,
    ]);
    await h.notes.saveNote(note.path, 'Nothing here');
    expect(await h.repos.notes.notesMentioning('goal', goal.id)).toEqual([]);
  });

  it('respects the mirror settings', async () => {
    const h = await setup({}, { 'vault.mirror_goals': false });
    await goalWithMilestones(h);
    await h.mirror.flush();
    expect(h.fs.files().filter((p) => p.startsWith('Goals/'))).toEqual([]);
  });
});

describe('skill mirror notes', () => {
  async function tree(h: NotesHarness) {
    const t = await h.skills.createTree({ name: 'Rust' });
    const syntax = await h.skills.createSkill(t.id, { name: 'Syntax', description: 'Basics' });
    const own = await h.skills.createSkill(t.id, {
      name: 'Ownership',
      masteryCriteria: 'Explain borrowing',
    });
    await h.skills.addEdge(syntax.id, own.id, 2);
    return { t, syntax, own };
  }

  it('writes skill notes in a folder per tree plus a tree index with links', async () => {
    const h = await setup();
    const { t, syntax, own } = await tree(h);
    await h.mirror.flush();
    expect(
      h.fs
        .files()
        .filter((p) => p.startsWith('Skills/'))
        .sort(),
    ).toEqual(['Skills/Rust/Ownership.md', 'Skills/Rust/Syntax.md', 'Skills/Rust/_Rust.md']);
    expect(frontmatterOf(h, 'Skills/Rust/Ownership.md')).toMatchObject({
      llg_id: own.id,
      llg_type: 'skill',
      tree: '[[_Rust]]',
      prerequisites: ['[[Syntax]]'],
      level: 0,
      max_level: 10,
    });
    expect(h.fs.text('Skills/Rust/Ownership.md')).toContain('Explain borrowing');
    expect(h.fs.text('Skills/Rust/_Rust.md')).toContain('[[Syntax]]');
    expect(frontmatterOf(h, 'Skills/Rust/_Rust.md')).toMatchObject({
      llg_id: t.id,
      llg_type: 'skill_tree',
    });
    expect((await h.repos.skills.getSkill(syntax.id))?.notePath).toBe('Skills/Rust/Syntax.md');
  });

  it('links goals to their skills and uses path links for duplicate names', async () => {
    const h = await setup({ 'Other/Syntax.md': 'a plain note called Syntax' });
    const { syntax } = await tree(h);
    const goal = await h.goals.createGoal({ title: 'Rust goal' });
    await h.skills.setGoalSkills(goal.id, [syntax.id]);
    await h.mirror.flush();
    expect(frontmatterOf(h, 'Goals/Rust goal.md').skills).toEqual(['[[Rust/Syntax]]']);
  });
});

describe('Obsidian vault', () => {
  it('writes mirrors only inside the app folder', async () => {
    const h = await setup({ 'Personal/Diary.md': 'I wrote [[Learn Rust]]' }, OBSIDIAN);
    await goalWithMilestones(h);
    const t = await h.skills.createTree({ name: 'T' });
    await h.skills.createSkill(t.id, { name: 'S' });
    await h.mirror.flush();
    expect(
      h.fs.files().filter((p) => !p.startsWith('LifeLikeGame/') && p !== 'Personal/Diary.md'),
    ).toEqual([]);
    expect(h.fs.files()).toContain('LifeLikeGame/Goals/Learn Rust.md');
    // The personal note's link now resolves to the mirror — read-only, no rewrite.
    expect(h.fs.text('Personal/Diary.md')).toBe('I wrote [[Learn Rust]]');
    expect(
      (await h.notes.backlinks('LifeLikeGame/Goals/Learn Rust.md')).map((b) => b.path),
    ).toEqual(['Personal/Diary.md']);
  });
});
