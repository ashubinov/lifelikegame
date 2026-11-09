import { describe, expect, it } from 'vitest';
import {
  dailyNotePath,
  formatDateWith,
  isDailyPath,
  parseDailyNotesConfig,
  parseDailyPath,
  renderTemplate,
} from './daily';
import { patchFrontmatter, readAliases, splitFrontmatter } from './frontmatter';
import { hashText } from './hash';
import { createLinkResolver, retargetLinks, shortestLinkTarget, type ResolverNote } from './links';
import {
  basename,
  dirname,
  isInside,
  relativePath,
  replacePrefix,
  resolveRelative,
  sanitizeFileName,
  uniquePath,
} from './paths';
import { parseHeadings, parseInlineTags, parseLinks, parseNote } from './parse';
import { buildFtsQuery, splitSnippet } from './search';
import { foldYo, nameKey } from './text';

describe('text', () => {
  it('folds ё to е and compares names loosely', () => {
    expect(foldYo('Ёжик, ёлка')).toBe('Ежик, елка');
    expect(nameKey('  ЁЖИК ')).toBe(nameKey('ежик'));
  });
  it('hashes equal text equally and different text differently', () => {
    expect(hashText('abc')).toBe(hashText('abc'));
    expect(hashText('abc')).not.toBe(hashText('abd'));
    expect(hashText('')).toHaveLength(14);
  });
});

describe('paths', () => {
  it('sanitises file names for Windows', () => {
    expect(sanitizeFileName('a<b>c:d"e/f\\g|h?i*j')).toBe('a b c d e f g h i j');
    expect(sanitizeFileName('  trailing dots... ')).toBe('trailing dots');
    expect(sanitizeFileName('CON')).toBe('CON_');
    expect(sanitizeFileName('???', 'x')).toBe('x');
    expect(sanitizeFileName('a'.repeat(300))).toHaveLength(120);
    expect(sanitizeFileName('Заметка про ёжика')).toBe('Заметка про ёжика');
  });
  it('resolves collisions with (2), (3)…', () => {
    const taken = new Set(['A.md', 'A (2).md']);
    expect(uniquePath('A.md', (p) => taken.has(p))).toBe('A (3).md');
    expect(uniquePath('B.md', (p) => taken.has(p))).toBe('B.md');
    // The file being renamed may keep its own name.
    expect(uniquePath('A.md', (p) => taken.has(p), 'A.md')).toBe('A.md');
  });
  it('knows what is inside a folder, ignoring case', () => {
    expect(isInside('App/Notes/a.md', 'app')).toBe(true);
    expect(isInside('App2/a.md', 'App')).toBe(false);
    expect(isInside('x.md', '')).toBe(true);
    expect(replacePrefix('A/B/c.md', 'A/B', 'A/Z')).toBe('A/Z/c.md');
  });
  it('builds and resolves relative paths', () => {
    expect(relativePath('A/B/n.md', 'A/C/m.md')).toBe('../C/m.md');
    expect(relativePath('A/n.md', 'A/m.md')).toBe('m.md');
    expect(resolveRelative('A/B/n.md', '../C/m.md')).toBe('A/C/m.md');
    expect(resolveRelative('n.md', '../x.md')).toBeNull();
    expect(basename('A/B.md')).toBe('B.md');
    expect(dirname('A/B.md')).toBe('A');
  });
});

describe('frontmatter', () => {
  it('splits frontmatter from the body and parses YAML', () => {
    const s = splitFrontmatter('---\ntitle: Hi\naliases:\n  - X\n  - Y\n---\nBody\n');
    expect(s.data).toEqual({ title: 'Hi', aliases: ['X', 'Y'] });
    expect(s.body).toBe('Body\n');
    expect(readAliases(s.data)).toEqual(['X', 'Y']);
  });
  it('treats text without a closing fence as plain body', () => {
    const s = splitFrontmatter('---\nno end\n');
    expect(s.raw).toBeNull();
    expect(s.body).toBe('---\nno end\n');
  });
  it('flags invalid YAML and keeps dates as strings', () => {
    expect(splitFrontmatter('---\na: [\n---\nB').invalid).toBe(true);
    expect(splitFrontmatter('---\nd: 2026-06-01\n---\n').data.d).toBe('2026-06-01');
  });
  it('patches keys without touching the body', () => {
    const out = patchFrontmatter('---\na: 1\n---\nBody [[x]]\n', { b: 'two', a: undefined });
    expect(out).toBe('---\nb: two\n---\nBody [[x]]\n');
    expect(patchFrontmatter('Just text', { k: 'v' })).toBe('---\nk: v\n---\nJust text');
  });
  it('leaves a note with broken YAML alone', () => {
    const broken = '---\na: [\n---\nB';
    expect(patchFrontmatter(broken, { k: 1 })).toBe(broken);
  });
});

describe('parseNote', () => {
  const text = [
    '---',
    'aliases: [Alt]',
    'tags: [project, area/health]',
    'skills: ["[[Ownership]]"]',
    '---',
    '# Heading One',
    'Text with [[Target#Part|shown]] and ![[pic.png]] and [md](Other%20Note.md#sec) and [web](https://x.y).',
    '```',
    '[[in code]] #nottag',
    '```',
    'Inline `[[code]]` and #real/tag and #123 and a#b.',
    '## Second ##',
    '<!-- [[commented]] -->',
  ].join('\n');
  const parsed = parseNote('Notes/Sample.md', text);

  it('extracts wikilinks, embeds and markdown links, skipping code and comments', () => {
    const targets = parsed.links.map((l) => [l.kind, l.target, l.heading, l.alias]);
    expect(targets).toContainEqual(['wikilink', 'Target', 'Part', 'shown']);
    expect(targets).toContainEqual(['embed', 'pic.png', null, null]);
    expect(targets).toContainEqual(['markdown', 'Other Note', 'sec', 'md']);
    expect(targets).toContainEqual(['wikilink', 'Ownership', null, null]); // from frontmatter
    expect(parsed.links.some((l) => l.target === 'in code' || l.target === 'code')).toBe(false);
    expect(parsed.links.some((l) => l.target === 'commented')).toBe(false);
    expect(parsed.links.some((l) => l.target.includes('x.y'))).toBe(false);
  });
  it('collects tags from frontmatter and text, not from code or pure numbers', () => {
    expect(parsed.tags.sort()).toEqual(['area/health', 'project', 'real/tag'].sort());
    expect(parseInlineTags('# Title\n#tag1 and text#no and (#paren)')).toEqual(['tag1', 'paren']);
  });
  it('reads headings, title, aliases, word count', () => {
    expect(parsed.headings.map((h) => [h.level, h.text])).toEqual([
      [1, 'Heading One'],
      [2, 'Second'],
    ]);
    expect(parsed.title).toBe('Sample');
    expect(parsed.aliases).toEqual(['Alt']);
    expect(parsed.wordCount).toBeGreaterThan(5);
  });
  it('folds ё in the search text', () => {
    expect(parseNote('x.md', 'Ёжик в тумане').searchBody).toBe('Ежик в тумане');
  });
  it('reads the mirror identity', () => {
    const p = parseNote('g.md', '---\nllg_id: abc\nllg_type: goal\n---\n');
    expect([p.llgId, p.llgType]).toEqual(['abc', 'goal']);
  });
  it('gives link offsets in the original text', () => {
    const body = 'aa [[One]] bb ![[Two|x]]';
    const links = parseLinks(body);
    expect(body.slice(links[0]?.start, links[0]?.end)).toBe('[[One]]');
    expect(body.slice(links[1]?.start, links[1]?.end)).toBe('![[Two|x]]');
    expect(parseHeadings('# a\n```\n# not\n```\n#b')).toHaveLength(1);
  });
  it('never throws on odd input', () => {
    expect(() => parseNote('x.md', '[[ ]] [[]] [](<>) ![[|]] \u0000')).not.toThrow();
  });
});

const note = (id: string, path: string, aliases: string[] = []): ResolverNote => ({
  id,
  path,
  title: basename(path).replace(/\.md$/, ''),
  aliases,
});

describe('link resolver', () => {
  const notes = [
    note('1', 'Notes/Alpha.md'),
    note('2', 'Archive/Alpha.md'),
    note('3', 'Notes/Beta.md', ['Бета алиас']),
    note('4', 'Skills/Языки/Ёж.md'),
  ];
  const resolver = createLinkResolver(notes);
  const wiki = (target: string) => ({ target, markdownStyle: false });

  it('prefers the note in the same folder, then the shortest path', () => {
    expect(resolver.resolve(wiki('Alpha'), 'Notes/x.md')?.id).toBe('1');
    expect(resolver.resolve(wiki('Alpha'), 'Archive/y.md')?.id).toBe('2');
    expect(resolver.resolve(wiki('alpha'), 'Other/z.md')?.id).toBe('1'); // shorter path
  });
  it('resolves by path suffix, alias, case and ё/е', () => {
    expect(resolver.resolve(wiki('Archive/Alpha'), 'x.md')?.id).toBe('2');
    expect(resolver.resolve(wiki('бета алиас'), 'x.md')?.id).toBe('3');
    expect(resolver.resolve(wiki('еж'), 'x.md')?.id).toBe('4');
    expect(resolver.resolve(wiki('Alpha.md'), 'x.md')?.id).toBeDefined();
  });
  it('returns null for missing notes and attachments, self for heading-only links', () => {
    expect(resolver.resolve(wiki('Nope'), 'x.md')).toBeNull();
    expect(resolver.resolve(wiki('photo.png'), 'x.md')).toBeNull();
    expect(resolver.resolve(wiki(''), 'Notes/Beta.md')?.id).toBe('3');
  });
  it('resolves relative markdown links', () => {
    expect(
      resolver.resolve({ target: '../Archive/Alpha', markdownStyle: true }, 'Notes/x.md')?.id,
    ).toBe('2');
  });
  it('picks the shortest unambiguous link text', () => {
    expect(shortestLinkTarget(notes[2]!, notes)).toBe('Beta');
    expect(shortestLinkTarget(notes[0]!, notes)).toBe('Notes/Alpha');
    expect(resolver.isNameUnique('Beta')).toBe(true);
    expect(resolver.isNameUnique('Alpha')).toBe(false);
  });
});

describe('retargetLinks', () => {
  const before = [note('t', 'Notes/Old.md'), note('s', 'Notes/Source.md'), note('o', 'Other.md')];
  const after = [
    note('t', 'Notes/New name.md'),
    note('s', 'Notes/Source.md'),
    note('o', 'Other.md'),
  ];
  const change = {
    oldNote: before[0]!,
    newPath: 'Notes/New name.md',
    before: createLinkResolver(before),
    after,
  };

  it('rewrites links to the renamed note and keeps heading and alias', () => {
    const src = 'a [[Old]] b [[old#Part|shown]] c ![[Old]] d [[Other]] e [md](Old.md)';
    const out = retargetLinks(src, parseLinks(src), 'Notes/Source.md', change);
    expect(out.content).toBe(
      'a [[New name]] b [[New name#Part|shown]] c ![[New name]] d [[Other]] e [](New%20name.md)'.replace(
        '[](',
        '[md](',
      ),
    );
    expect(out.changed).toBe(4);
  });
  it('keeps path-style links path-style', () => {
    const src = '[[Notes/Old]]';
    expect(retargetLinks(src, parseLinks(src), 'x.md', change).content).toBe('[[Notes/New name]]');
  });
  it('leaves links alone when the name does not change (a move)', () => {
    const moved = {
      ...change,
      newPath: 'Elsewhere/Old.md',
      after: [note('t', 'Elsewhere/Old.md'), ...before.slice(1)],
    };
    const src = '[[Old]] and [[Notes/Old]]';
    const out = retargetLinks(src, parseLinks(src), 'Notes/Source.md', moved);
    expect(out.content).toBe('[[Old]] and [[Elsewhere/Old]]');
  });
  it('does not touch links that resolve elsewhere or via an alias', () => {
    const withAlias = createLinkResolver([
      note('t', 'Notes/Old.md', ['Short']),
      ...before.slice(1),
    ]);
    const src = '[[Short]]';
    const out = retargetLinks(src, parseLinks(src), 'x.md', { ...change, before: withAlias });
    expect(out.changed).toBe(0);
  });
});

describe('daily notes', () => {
  it('formats Moment-style names', () => {
    expect(formatDateWith('YYYY-MM-DD', '2026-11-09')).toBe('2026-11-09');
    expect(formatDateWith('YYYY/MM/DD [день]', '2026-01-05')).toBe('2026/01/05 день');
    expect(formatDateWith('gggg-[W]ww', '2026-01-01')).toBe('2026-W01');
    expect(dailyNotePath('Journal', 'YYYY-MM-DD', '2026-11-09')).toBe('Journal/2026-11-09.md');
  });
  it('recognises daily note paths', () => {
    expect(parseDailyPath('Journal', 'YYYY-MM-DD', 'Journal/2026-11-09.md')).toBe('2026-11-09');
    expect(isDailyPath('Journal', 'YYYY-MM-DD', 'Journal/idea.md')).toBe(false);
    expect(isDailyPath('Journal', 'YYYY-MM-DD', 'Other/2026-11-09.md')).toBe(false);
    expect(parseDailyPath('J', 'YYYY/MM/YYYY-MM-DD', 'J/2026/11/2026-11-09.md')).toBe('2026-11-09');
    expect(parseDailyPath('J', 'YYYY-MM-DD', 'J/2026-13-40.md')).toBeNull();
  });
  it('fills templates', () => {
    const out = renderTemplate('# {{date}} {{date:DD.MM}}\n{{tasks_today}}|{{title}}|{{x}}', {
      date: '2026-11-09',
      tasksToday: '- [ ] a',
      title: 'T',
    });
    expect(out).toBe('# 2026-11-09 09.11\n- [ ] a|T|{{x}}');
  });
  it('reads Obsidian daily-notes.json', () => {
    expect(
      parseDailyNotesConfig('{"folder":"/Daily/","format":"DD-MM-YYYY","template":"/T/daily"}'),
    ).toEqual({
      folder: 'Daily',
      format: 'DD-MM-YYYY',
      template: 'T/daily',
    });
    expect(parseDailyNotesConfig('nope')).toEqual({});
  });
});

describe('search query', () => {
  it('builds prefix terms, folds ё and keeps phrases', () => {
    expect(buildFtsQuery('Ёжик tumан')).toBe('"ежик"* "tumан"*');
    expect(buildFtsQuery('"to be" or')).toBe('"to be" "or"*');
    expect(buildFtsQuery('   ?! ')).toBeNull();
  });
  it('splits snippets into plain and highlighted parts', () => {
    expect(splitSnippet('a <mark>b</mark> c')).toEqual([
      { text: 'a ', match: false },
      { text: 'b', match: true },
      { text: ' c', match: false },
    ]);
  });
});
