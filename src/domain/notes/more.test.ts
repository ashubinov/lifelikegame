import { describe, expect, it } from 'vitest';
import { checklistTitle, toggleCheckboxLine } from './checkbox';
import { collapseDiff, diffLines } from './diff';
import {
  buildGraph,
  clipLabel,
  fadeLevel,
  groupColor,
  HIGHLIGHT_FADE_MS,
  HIGHLIGHT_FADE_STEPS,
  labelOpacity,
  localSubgraph,
  nodeSize,
  parseGroupQuery,
  searchNodes,
  seedPositions,
  stepToward,
  type GraphInput,
  type GraphOptions,
} from './graph';
import {
  buildGoalMirror,
  buildSkillMirror,
  composeMirror,
  MIRROR_BEGIN,
  MIRROR_END,
  readMilestoneChecks,
  readMirrorMeta,
  readUserZone,
  type GoalMirrorData,
  type MirrorLabels,
} from './mirror';
import { isWebUrl, obsidianNoteUri, obsidianVaultUri } from './obsidian';
import { ancestorFolders, buildFileTree, type VaultEntry } from './tree';
import { splitFrontmatter } from './frontmatter';

const LABELS: MirrorLabels = {
  header: 'gen',
  why: 'Why',
  progress: 'Progress',
  deadline: 'Deadline',
  milestones: 'Milestones',
  skills: 'Skills',
  tree: 'Tree',
  goal: 'Goal',
  openTasks: 'Open tasks',
  description: 'Description',
  mastery: 'Mastery',
  resources: 'Resources',
  prerequisites: 'Prerequisites',
  recent: 'Recent',
  level: 'Level',
  tier: 'Tier',
  xp: 'XP',
  levelOf: '{{level}}/{{max}}',
};

describe('checkboxes', () => {
  it('flips a checkbox on one line and leaves the rest alone', () => {
    const text = '- [ ] one\n* [x] two\n1. [ ] three\nplain';
    expect(toggleCheckboxLine(text, 0)).toBe('- [x] one\n* [x] two\n1. [ ] three\nplain');
    expect(toggleCheckboxLine(text, 1)).toBe('- [ ] one\n* [ ] two\n1. [ ] three\nplain');
    expect(toggleCheckboxLine(text, 3)).toBeNull();
    expect(toggleCheckboxLine(text, 9)).toBeNull();
  });
  it('extracts the title of a checklist line', () => {
    expect(checklistTitle('  - [ ] Buy milk ^llg-abc')).toBe('Buy milk');
    expect(checklistTitle('1. Plain item')).toBe('Plain item');
  });
});

describe('diff', () => {
  it('marks added, removed and unchanged lines', () => {
    const d = diffLines('a\nb\nc', 'a\nx\nc\nd');
    expect(d.map((l) => `${l.kind[0]}:${l.text}`)).toEqual(['s:a', 'r:b', 'a:x', 's:c', 'a:d']);
  });
  it('collapses long unchanged stretches', () => {
    const mine = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n');
    const theirs = mine.replace('line 10', 'CHANGED');
    const collapsed = collapseDiff(diffLines(mine, theirs));
    expect(collapsed.some((l) => l.kind === 'gap')).toBe(true);
    expect(collapsed.filter((l) => l.kind === 'add')).toHaveLength(1);
  });
});

describe('obsidian links', () => {
  it('encodes the vault and file', () => {
    expect(obsidianNoteUri('My Vault', 'Life/Goals/Цель.md')).toBe(
      'obsidian://open?vault=My%20Vault&file=Life%2FGoals%2F%D0%A6%D0%B5%D0%BB%D1%8C',
    );
    expect(obsidianVaultUri('V')).toBe('obsidian://open?vault=V');
    expect(isWebUrl('https://x.y')).toBe(true);
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('file tree', () => {
  const entries: VaultEntry[] = [
    { path: 'App', size: 0, mtime: 1, dir: true },
    { path: 'App/Notes', size: 0, mtime: 1, dir: true },
    { path: 'App/Notes/b.md', size: 1, mtime: 30, dir: false },
    { path: 'App/Notes/a.md', size: 1, mtime: 10, dir: false },
    { path: 'App/Notes/pic.png', size: 1, mtime: 10, dir: false },
    { path: 'App/Empty', size: 0, mtime: 1, dir: true },
    { path: 'Outside.md', size: 1, mtime: 99, dir: false },
  ];
  it('shows folders first, notes only, and marks the rest of the vault read-only', () => {
    const tree = buildFileTree(entries, { root: '', appFolder: 'App', sort: 'name' });
    expect(tree.map((n) => [n.kind, n.name, n.readOnly])).toEqual([
      ['folder', 'App', false],
      ['note', 'Outside.md', true],
    ]);
    const app = tree[0];
    expect(app?.children.map((n) => n.name)).toEqual(['Empty', 'Notes']);
    expect(app?.children[1]?.children.map((n) => n.name)).toEqual(['a.md', 'b.md']);
  });
  it('sorts by modification time and can root the tree in the app folder', () => {
    const tree = buildFileTree(entries, { root: 'App', appFolder: 'App', sort: 'modified' });
    expect(tree.map((n) => n.name)).toEqual(['Empty', 'Notes']);
    expect(tree[1]?.children.map((n) => n.name)).toEqual(['b.md', 'a.md']);
  });
  it('lists the folders above a note', () => {
    expect(ancestorFolders('A/B/c.md')).toEqual(['A', 'A/B']);
    expect(ancestorFolders('c.md')).toEqual([]);
  });
});

const GOAL: GoalMirrorData = {
  id: 'g1',
  title: 'Learn Rust',
  status: 'active',
  why: 'Build\nthings',
  description: null,
  targetDate: '2027-01-01',
  areaName: 'Карьера и учёба',
  progress: 0.426,
  milestones: [
    { id: 'm1', title: 'Basics', done: true, dueDate: null },
    { id: 'm2', title: 'Traits', done: false, dueDate: '2026-12-01' },
  ],
  skillLinks: ['[[Ownership]]'],
  treeLinks: ['[[_Rust]]'],
  openTasks: ['Read chapter 4'],
};

describe('mirror notes', () => {
  const built = buildGoalMirror(GOAL, LABELS);
  it('builds the frontmatter and the generated zone of a goal', () => {
    expect(built.frontmatter).toMatchObject({
      llg_id: 'g1',
      llg_type: 'goal',
      status: 'active',
      area: 'Карьера и учёба',
      progress: 43,
      target_date: '2027-01-01',
      skills: ['[[Ownership]]'],
      tags: ['llg/goal', 'area/карьера-и-учёба'],
    });
    expect(built.generated).toContain('> [!quote] Why\n> Build\n> things');
    expect(built.generated).toContain('- [x] Basics ^llg-m1');
    expect(built.generated).toContain('- [ ] Traits (2026-12-01) ^llg-m2');
    expect(built.generated).toContain('Tree: [[_Rust]]');
    expect(built.generated).toContain('- Read chapter 4');
  });

  it('creates a file, then reports "no change" for identical content', () => {
    const first = composeMirror(null, built, '2026-11-09T10:00:00.000Z');
    expect(first.changed).toBe(true);
    expect(first.content).toContain(MIRROR_BEGIN);
    const second = composeMirror(first.content, built, '2026-11-09T11:00:00.000Z');
    expect(second.changed).toBe(false);
    expect(second.content).toBe(first.content);
  });

  it('replaces only the generated zone and app-owned keys', () => {
    const first = composeMirror(null, built, 'T1').content;
    const withUser =
      first
        .replace('  - area/карьера-и-учёба', '  - area/карьера-и-учёба\n  - mine')
        .replace('updated:', 'color: red\nupdated:') + 'Mine below\n';
    const next = composeMirror(
      withUser,
      buildGoalMirror({ ...GOAL, status: 'paused', progress: 0.5 }, LABELS),
      'T2',
    );
    expect(next.changed).toBe(true);
    const data = splitFrontmatter(next.content).data;
    expect(data).toMatchObject({ status: 'paused', progress: 50, color: 'red', updated: 'T2' });
    expect(data.tags).toEqual(['llg/goal', 'area/карьера-и-учёба', 'mine']);
    expect(readUserZone(next.content)).toContain('Mine below');
    expect(next.content.split(MIRROR_BEGIN)).toHaveLength(2);
  });

  it('inserts a new zone when the user deleted the markers, keeping their text', () => {
    const broken = '---\nllg_id: g1\nllg_type: goal\n---\n\nonly my text\n';
    const next = composeMirror(broken, built, 'T');
    expect(next.content).toContain(MIRROR_BEGIN);
    expect(next.content).toContain('only my text');
    expect(next.content.indexOf(MIRROR_END)).toBeLessThan(next.content.indexOf('only my text'));
  });

  it('survives broken YAML by rewriting the frontmatter and keeping the body', () => {
    const next = composeMirror('---\nx: [\n---\n\nbody text\n', built, 'T');
    expect(next.changed).toBe(true);
    expect(splitFrontmatter(next.content).data.llg_id).toBe('g1');
    expect(next.content).toContain('body text');
  });

  it('reads identity and milestone checkboxes back, only inside the zone', () => {
    const text = `${composeMirror(null, built, 'T').content}\n- [x] Outside ^llg-m9\n`;
    expect(readMirrorMeta(text)).toMatchObject({ llgId: 'g1', llgType: 'goal' });
    expect(readMirrorMeta('plain')).toBeNull();
    expect([...readMilestoneChecks(text)]).toEqual([
      ['m1', true],
      ['m2', false],
    ]);
  });

  it('builds a skill note with prerequisites, resources and activity', () => {
    const skill = buildSkillMirror(
      {
        id: 's1',
        name: 'Ownership',
        description: 'Borrowing',
        masteryCriteria: 'Explain it',
        treeName: 'Rust',
        treeLink: '[[_Rust]]',
        level: 2,
        maxLevel: 10,
        state: 'in_progress',
        xp: 120.4,
        prerequisites: [{ link: '[[Syntax]]', requiredLevel: 3 }],
        resources: [{ title: 'The Book', url: 'https://doc.rust-lang.org', done: true }],
        recent: [{ date: '2026-11-08', xp: 12 }],
      },
      LABELS,
    );
    expect(skill.frontmatter).toMatchObject({
      llg_type: 'skill',
      tree: '[[_Rust]]',
      level: 2,
      prerequisites: ['[[Syntax]]'],
      tags: ['llg/skill', 'tree/rust'],
    });
    expect(skill.generated).toContain('2/10');
    expect(skill.generated).toContain('- [x] [The Book](https://doc.rust-lang.org)');
    expect(skill.generated).toContain('- 2026-11-08: +12 XP');
  });
});

describe('graph', () => {
  const input: GraphInput = {
    notes: [
      {
        id: 'n1',
        path: 'App/Notes/A.md',
        title: 'A',
        kind: 'note',
        entityType: null,
        entityId: null,
        tags: ['rust'],
        mtime: 100,
      },
      {
        id: 'n2',
        path: 'App/Notes/B.md',
        title: 'B',
        kind: 'note',
        entityType: null,
        entityId: null,
        tags: [],
        mtime: 200,
      },
      {
        id: 'n3',
        path: 'App/Journal/2026-11-09.md',
        title: '2026-11-09',
        kind: 'daily',
        entityType: null,
        entityId: null,
        tags: [],
        mtime: 300,
      },
      {
        id: 'n4',
        path: 'App/Goals/Rust.md',
        title: 'Rust',
        kind: 'entity_mirror',
        entityType: 'goal',
        entityId: 'g1',
        tags: [],
        mtime: 400,
      },
      {
        id: 'n5',
        path: 'Other/Out.md',
        title: 'Out',
        kind: 'note',
        entityType: null,
        entityId: null,
        tags: ['rust'],
        mtime: 500,
      },
      {
        id: 'n6',
        path: 'App/Notes/Lonely.md',
        title: 'Lonely',
        kind: 'note',
        entityType: null,
        entityId: null,
        tags: [],
        mtime: 600,
      },
    ],
    links: [
      { fromId: 'n1', toId: 'n2', kind: 'wikilink', target: 'B' },
      { fromId: 'n2', toId: 'n1', kind: 'wikilink', target: 'A' },
      { fromId: 'n1', toId: 'n4', kind: 'wikilink', target: 'Rust' },
      { fromId: 'n1', toId: null, kind: 'embed', target: 'Attachments/pic.png' },
      { fromId: 'n5', toId: 'n1', kind: 'wikilink', target: 'A' },
    ],
    entityLinks: [{ noteId: 'n2', entityType: 'goal', entityId: 'g1' }],
    goals: [
      { id: 'g1', title: 'Rust' },
      { id: 'g2', title: 'No note goal' },
    ],
    skills: [
      { id: 's1', name: 'Syntax' },
      { id: 's2', name: 'Ownership' },
    ],
    goalSkills: [{ goalId: 'g2', skillId: 's1' }],
    prerequisites: [{ fromSkillId: 's1', toSkillId: 's2' }],
    tasks: [{ id: 't1', title: 'Read', goalId: 'g2' }],
  };
  const base: GraphOptions = {
    appFolder: 'App',
    scope: 'app_folder',
    showOrphans: true,
    showTasks: false,
    showTags: false,
    showAttachments: false,
    showEntities: true,
  };
  const labels = (g: { nodes: { label: string }[] }) => g.nodes.map((n) => n.label).sort();

  it('shows the app folder with typed nodes, entity nodes and merged edges', () => {
    const g = buildGraph(input, base);
    expect(labels(g)).toEqual([
      '2026-11-09',
      'A',
      'B',
      'Lonely',
      'No note goal',
      'Ownership',
      'Rust',
      'Syntax',
    ]);
    expect(g.nodes.find((n) => n.label === 'Rust')?.type).toBe('goal');
    expect(g.nodes.find((n) => n.label === '2026-11-09')?.type).toBe('daily');
    // A <-> B is one edge; A -> Rust and B -> Rust (entity link) both exist; goal2 - skill; prerequisite.
    expect(g.edges).toHaveLength(5);
    expect(g.nodes.find((n) => n.label === 'A')?.degree).toBe(2);
  });
  it('hides orphans, entities, and filters by date and scope', () => {
    expect(labels(buildGraph(input, { ...base, showOrphans: false }))).not.toContain('Lonely');
    expect(labels(buildGraph(input, { ...base, showEntities: false }))).toEqual([
      '2026-11-09',
      'A',
      'B',
      'Lonely',
    ]);
    expect(labels(buildGraph(input, { ...base, scope: 'entire_vault' }))).toContain('Out');
    expect(labels(buildGraph(input, { ...base, modifiedFrom: 150, modifiedTo: 250 }))).toContain(
      'B',
    );
    expect(
      labels(buildGraph(input, { ...base, modifiedFrom: 150, modifiedTo: 250 })),
    ).not.toContain('A');
  });
  it('adds tasks, tags and attachments on request', () => {
    const g = buildGraph(input, {
      ...base,
      showTasks: true,
      showTags: true,
      showAttachments: true,
    });
    expect(g.nodes.filter((n) => n.type === 'task')).toHaveLength(1);
    expect(g.nodes.find((n) => n.type === 'tag')?.label).toBe('#rust');
    expect(g.nodes.find((n) => n.type === 'attachment')?.label).toBe('pic.png');
  });
  it('takes the neighbourhood of a node', () => {
    const g = buildGraph(input, base);
    const a = g.nodes.find((n) => n.label === 'A');
    const one = localSubgraph(g, a?.id ?? '', 1);
    expect(labels(one)).toEqual(['A', 'B', 'Rust']);
    const two = localSubgraph(g, a?.id ?? '', 2);
    expect(labels(two)).toEqual(['A', 'B', 'Rust']);
    expect(localSubgraph(g, 'missing', 1).nodes).toEqual([]);
  });
  it('groups nodes by queries and finds them by text', () => {
    const g = buildGraph(input, { ...base, showTags: true });
    const find = (label: string) => g.nodes.find((n) => n.label === label);
    expect(parseGroupQuery('path:Journal')(find('2026-11-09')!)).toBe(true);
    expect(parseGroupQuery('path:Journal')(find('A')!)).toBe(false);
    expect(parseGroupQuery('tag:#rust')(find('A')!)).toBe(true);
    expect(parseGroupQuery('type:goal')(find('Rust')!)).toBe(true);
    expect(parseGroupQuery('type:goal tag:#rust')(find('Rust')!)).toBe(false);
    expect(parseGroupQuery('')(find('A')!)).toBe(false);
    expect(
      groupColor(find('Rust')!, [
        { query: 'type:note', color: '#111111' },
        { query: 'type:goal', color: '#222222' },
      ]),
    ).toBe('#222222');
    expect([...searchNodes(g, 'rus')].length).toBeGreaterThan(0);
    expect(nodeSize(0)).toBeLessThan(nodeSize(50));
    expect(nodeSize(10_000)).toBeLessThanOrEqual(16);
  });

  it('clips long labels and fades labels in above the threshold', () => {
    expect(clipLabel('Короткое название')).toBe('Короткое название');
    const clipped = clipLabel('a'.repeat(40));
    expect(clipped).toHaveLength(32);
    expect(clipped.endsWith('…')).toBe(true);
    expect(clipLabel('слово '.repeat(10), 7)).toBe('слово…');

    expect(labelOpacity(8, 8)).toBe(0);
    expect(labelOpacity(10, 8)).toBe(0.5);
    expect(labelOpacity(20, 8)).toBe(1);
    expect(labelOpacity(2, 8)).toBe(0);
    expect(labelOpacity(5, 0)).toBe(1);
  });

  it('seeds new nodes beside a placed neighbour, the rest around the middle', () => {
    let n = 0;
    const random = (): number => {
      n += 1;
      return (n * 0.37) % 1;
    };
    const known = new Map([
      ['a', { x: 100, y: 100 }],
      ['b', { x: 300, y: 100 }],
    ]);
    const seeded = seedPositions({
      nodes: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id })),
      edges: [
        { source: 'c', target: 'a' }, // c grows out of a
        { source: 'c', target: 'd' }, // d out of c (two steps from a)
        { source: 'e', target: 'f' }, // e–f are not linked to anything placed
      ],
      known,
      random,
    });
    expect([...seeded.keys()].sort()).toEqual(['c', 'd', 'e', 'f']);
    const at = (id: string): { x: number; y: number } => seeded.get(id) ?? { x: NaN, y: NaN };
    const far = (p: { x: number; y: number }, q: { x: number; y: number }): number =>
      Math.hypot(p.x - q.x, p.y - q.y);
    expect(far(at('c'), { x: 100, y: 100 })).toBeGreaterThanOrEqual(10);
    expect(far(at('c'), { x: 100, y: 100 })).toBeLessThanOrEqual(20);
    expect(far(at('d'), at('c'))).toBeLessThanOrEqual(20);
    // The unlinked pair lands around the middle of the placed nodes, and stays together.
    expect(far(at('e'), { x: 200, y: 100 })).toBeLessThanOrEqual(Math.sqrt(6) * 8 + 20);
    expect(far(at('e'), at('f'))).toBeLessThanOrEqual(20);
    for (const point of seeded.values()) {
      expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
    }

    // Nothing to do when every node has a place; a fresh graph puts its centre in the middle.
    expect(seedPositions({ nodes: [{ id: 'a' }], edges: [], known }).size).toBe(0);
    const fresh = seedPositions({
      nodes: [{ id: 'x' }, { id: 'y' }],
      edges: [{ source: 'x', target: 'y' }],
      known: new Map(),
      centerId: 'x',
      random,
    });
    expect(fresh.get('x')).toEqual({ x: 0, y: 0 });
    expect(far(fresh.get('y') ?? { x: NaN, y: NaN }, { x: 0, y: 0 })).toBeLessThanOrEqual(20);
  });

  it('steps a highlight fade towards its target without overshooting', () => {
    expect(stepToward(0, 1, 0.25)).toBe(0.25);
    expect(stepToward(0.9, 1, 0.25)).toBe(1);
    expect(stepToward(1, 0, 0.4)).toBe(0.6);
    expect(stepToward(0.1, 0, 0.4)).toBe(0);
    expect(stepToward(0.5, 0.5, 0.4)).toBe(0.5);
    expect(stepToward(0.5, 1, 0)).toBe(0.5);
    expect(stepToward(0.5, 1, Number.NaN)).toBe(0.5);

    // At 60 frames a second a whole fade is over within its duration and lands exactly on 1.
    let value = 0;
    const frames = Math.ceil(HIGHLIGHT_FADE_MS / 16) + 1;
    for (let frame = 0; frame < frames; frame += 1) {
      value = stepToward(value, 1, 16 / HIGHLIGHT_FADE_MS);
    }
    expect(value).toBe(1);
  });

  it('eases the fade and rounds it to a few steps', () => {
    expect(fadeLevel(0)).toBe(0);
    expect(fadeLevel(1)).toBe(1);
    expect(fadeLevel(0.5)).toBe(0.5);
    expect(fadeLevel(-3)).toBe(0);
    expect(fadeLevel(7)).toBe(1);
    // Slow at both ends, monotonic in between.
    expect(fadeLevel(0.1)).toBeLessThan(0.1);
    expect(fadeLevel(0.9)).toBeGreaterThan(0.9);
    const levels = Array.from({ length: 21 }, (_, i) => fadeLevel(i / 20));
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1] ?? 0);
    }
    expect(new Set(levels).size).toBeLessThanOrEqual(HIGHLIGHT_FADE_STEPS + 1);
    for (const level of levels) expect(Number.isInteger(level * HIGHLIGHT_FADE_STEPS)).toBe(true);
  });
});
