/**
 * Entity mirror notes (docs/obsidian.md "Entity mirror note format").
 *
 * The frontmatter is owned by the app; the body has a generated zone between two markers that is
 * rewritten on every relevant change, and everything after the end marker belongs to the user and
 * is never touched. This module is pure: it builds the text for a goal / skill / skill tree and
 * merges it into whatever is already in the file.
 */
import { joinNote, splitFrontmatter, type Frontmatter } from './frontmatter';

export const MIRROR_BEGIN = '<!-- llg:begin -->';
export const MIRROR_END = '<!-- llg:end -->';
/** Prefix of the hidden block id appended to every generated milestone line. */
export const MILESTONE_ID_PREFIX = '^llg-';

export const MIRROR_TYPES = ['goal', 'skill', 'skill_tree'] as const;
export type MirrorType = (typeof MIRROR_TYPES)[number];

export interface MirrorLabels {
  header: string;
  why: string;
  progress: string;
  deadline: string;
  milestones: string;
  skills: string;
  tree: string;
  goal: string;
  openTasks: string;
  description: string;
  mastery: string;
  resources: string;
  prerequisites: string;
  recent: string;
  level: string;
  tier: string;
  xp: string;
  /** `{{level}}` / `{{max}}` placeholders. */
  levelOf: string;
}

export interface BuiltMirror {
  type: MirrorType;
  /** Frontmatter written by the app, without `updated`. */
  frontmatter: Frontmatter;
  /** The text between the markers (without them). */
  generated: string;
}

/** Keys the app owns in every mirror's frontmatter. The user's own keys are kept. */
const APP_TAG_PREFIXES = ['llg/', 'area/', 'tree/'];

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_/-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function callout(kind: string, title: string, body: string): string[] {
  const lines = body.trim().split(/\r?\n/);
  return [`> [!${kind}] ${title}`, ...lines.map((line) => `> ${line}`.trimEnd())];
}

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key] ?? ''));
}

// ---- Goal ------------------------------------------------------------------------------------

export interface GoalMirrorData {
  id: string;
  title: string;
  status: string;
  why: string | null;
  description: string | null;
  targetDate: string | null;
  areaName: string | null;
  /** 0..1 */
  progress: number;
  milestones: { id: string; title: string; done: boolean; dueDate: string | null }[];
  /** Ready-made `[[…]]` links. */
  skillLinks: string[];
  treeLinks: string[];
  openTasks: string[];
}

export function buildGoalMirror(data: GoalMirrorData, labels: MirrorLabels): BuiltMirror {
  const percent = Math.round(Math.min(1, Math.max(0, data.progress)) * 100);
  const lines: string[] = [`<!-- ${labels.header} -->`];
  if (data.why?.trim()) lines.push(...callout('quote', labels.why, data.why), '');
  const facts = [`**${labels.progress}:** ${percent} %`];
  if (data.targetDate) facts.push(`**${labels.deadline}:** ${data.targetDate}`);
  lines.push(facts.join(' · '), '');
  if (data.description?.trim()) lines.push(data.description.trim(), '');
  if (data.milestones.length > 0) {
    lines.push(`## ${labels.milestones}`);
    for (const m of data.milestones) {
      const due = m.dueDate ? ` (${m.dueDate})` : '';
      lines.push(`- [${m.done ? 'x' : ' '}] ${m.title}${due} ${MILESTONE_ID_PREFIX}${m.id}`);
    }
    lines.push('');
  }
  if (data.treeLinks.length > 0 || data.skillLinks.length > 0) {
    lines.push(`## ${labels.skills}`);
    for (const tree of data.treeLinks) lines.push(`- ${labels.tree}: ${tree}`);
    for (const skill of data.skillLinks) lines.push(`- ${skill}`);
    lines.push('');
  }
  if (data.openTasks.length > 0) {
    lines.push(`## ${labels.openTasks}`);
    for (const task of data.openTasks) lines.push(`- ${task}`);
    lines.push('');
  }
  const tags = ['llg/goal'];
  if (data.areaName && slug(data.areaName) !== '') tags.push(`area/${slug(data.areaName)}`);
  const frontmatter: Frontmatter = {
    llg_id: data.id,
    llg_type: 'goal',
    title: data.title,
    status: data.status,
    ...(data.areaName ? { area: data.areaName } : {}),
    progress: percent,
    target_date: data.targetDate,
    skills: data.skillLinks,
    tags,
  };
  return { type: 'goal', frontmatter, generated: lines.join('\n').trimEnd() };
}

// ---- Skill -----------------------------------------------------------------------------------

export interface SkillMirrorData {
  id: string;
  name: string;
  description: string | null;
  masteryCriteria: string | null;
  treeName: string;
  treeLink: string;
  level: number;
  maxLevel: number;
  state: string;
  xp: number;
  prerequisites: { link: string; requiredLevel: number }[];
  resources: { title: string; url?: string; done: boolean }[];
  recent: { date: string; xp: number }[];
}

export function buildSkillMirror(data: SkillMirrorData, labels: MirrorLabels): BuiltMirror {
  const lines: string[] = [`<!-- ${labels.header} -->`];
  lines.push(
    `**${labels.level}:** ${fill(labels.levelOf, { level: data.level, max: data.maxLevel })} · **${labels.xp}:** ${Math.round(data.xp)} · ${labels.tree}: ${data.treeLink}`,
    '',
  );
  if (data.description?.trim()) lines.push(data.description.trim(), '');
  if (data.masteryCriteria?.trim()) {
    lines.push(`## ${labels.mastery}`, data.masteryCriteria.trim(), '');
  }
  if (data.prerequisites.length > 0) {
    lines.push(`## ${labels.prerequisites}`);
    for (const p of data.prerequisites)
      lines.push(`- ${p.link} (${labels.level} ${p.requiredLevel})`);
    lines.push('');
  }
  if (data.resources.length > 0) {
    lines.push(`## ${labels.resources}`);
    for (const r of data.resources) {
      const title = r.url ? `[${r.title}](${r.url})` : r.title;
      lines.push(`- [${r.done ? 'x' : ' '}] ${title}`);
    }
    lines.push('');
  }
  if (data.recent.length > 0) {
    lines.push(`## ${labels.recent}`);
    for (const r of data.recent) lines.push(`- ${r.date}: +${Math.round(r.xp)} ${labels.xp}`);
    lines.push('');
  }
  const tags = ['llg/skill'];
  if (slug(data.treeName) !== '') tags.push(`tree/${slug(data.treeName)}`);
  const frontmatter: Frontmatter = {
    llg_id: data.id,
    llg_type: 'skill',
    title: data.name,
    tree: data.treeLink,
    state: data.state,
    level: data.level,
    max_level: data.maxLevel,
    prerequisites: data.prerequisites.map((p) => p.link),
    tags,
  };
  return { type: 'skill', frontmatter, generated: lines.join('\n').trimEnd() };
}

// ---- Skill tree index --------------------------------------------------------------------------

export interface TreeMirrorData {
  id: string;
  name: string;
  description: string | null;
  goalLink: string | null;
  tiers: { tier: number; skills: { link: string; level: number; maxLevel: number }[] }[];
}

export function buildTreeMirror(data: TreeMirrorData, labels: MirrorLabels): BuiltMirror {
  const lines: string[] = [`<!-- ${labels.header} -->`];
  if (data.description?.trim()) lines.push(data.description.trim(), '');
  if (data.goalLink) lines.push(`${labels.goal}: ${data.goalLink}`, '');
  for (const tier of data.tiers) {
    lines.push(`## ${labels.tier} ${tier.tier + 1}`);
    for (const skill of tier.skills) {
      lines.push(
        `- ${skill.link} — ${fill(labels.levelOf, { level: skill.level, max: skill.maxLevel })}`,
      );
    }
    lines.push('');
  }
  const frontmatter: Frontmatter = {
    llg_id: data.id,
    llg_type: 'skill_tree',
    name: data.name,
    tags: ['llg/skill-tree'],
  };
  return { type: 'skill_tree', frontmatter, generated: lines.join('\n').trimEnd() };
}

// ---- Merging into an existing file --------------------------------------------------------------

function isAppTag(tag: unknown): boolean {
  return typeof tag === 'string' && APP_TAG_PREFIXES.some((prefix) => tag.startsWith(prefix));
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function zone(body: string): { before: string; generated: string; after: string } | null {
  const begin = body.indexOf(MIRROR_BEGIN);
  if (begin < 0) return null;
  const end = body.indexOf(MIRROR_END, begin + MIRROR_BEGIN.length);
  if (end < 0) return null;
  return {
    before: body.slice(0, begin),
    generated: body.slice(begin + MIRROR_BEGIN.length, end),
    after: body.slice(end + MIRROR_END.length),
  };
}

export interface ComposedMirror {
  content: string;
  /** `false` when the file already holds exactly this (nothing to write). */
  changed: boolean;
}

/**
 * Merges `built` into `existing` (`null` = the file does not exist). App-owned frontmatter keys
 * and the generated zone are replaced, the user's own keys, tags, text above the zone and
 * everything below it are kept byte for byte. `updated` is bumped only when something changed.
 */
export function composeMirror(
  existing: string | null,
  built: BuiltMirror,
  now: string,
): ComposedMirror {
  const block = `${MIRROR_BEGIN}\n${built.generated}\n${MIRROR_END}`;
  if (existing === null) {
    const content = joinNote({ ...built.frontmatter, updated: now }, `\n${block}\n\n`);
    return { content, changed: true };
  }

  const split = splitFrontmatter(existing);
  if (split.invalid) {
    // Broken YAML: do not guess. Rewrite the frontmatter, keep the body.
    const found = zone(split.body);
    const body = found
      ? `${found.before}${block}${found.after}`
      : `\n${block}\n\n${split.body.replace(/^\n+/, '')}`;
    return { content: joinNote({ ...built.frontmatter, updated: now }, body), changed: true };
  }

  const found = zone(split.body);
  const userTags = Array.isArray(split.data.tags)
    ? (split.data.tags as unknown[]).filter((t) => !isAppTag(t))
    : [];
  const builtTags: unknown[] = Array.isArray(built.frontmatter.tags) ? built.frontmatter.tags : [];
  const appFrontmatter: Frontmatter = { ...built.frontmatter, tags: [...builtTags, ...userTags] };

  const unchangedFrontmatter = Object.entries(appFrontmatter).every(([key, value]) =>
    sameJson(split.data[key], value),
  );
  const unchangedZone = found !== null && found.generated.trim() === built.generated.trim();
  if (unchangedFrontmatter && unchangedZone) return { content: existing, changed: false };

  const merged: Frontmatter = { ...appFrontmatter, updated: now };
  for (const [key, value] of Object.entries(split.data)) {
    if (!(key in merged)) merged[key] = value;
  }
  const body = found
    ? `${found.before}${block}${found.after}`
    : `\n${block}\n\n${split.body.replace(/^\n+/, '')}`;
  return { content: joinNote(merged, body), changed: true };
}

// ---- Reading a mirror note back ------------------------------------------------------------------

export interface MirrorMeta {
  llgId: string;
  llgType: string;
  frontmatter: Frontmatter;
}

/** The mirror identity of a note (`llg_id` + `llg_type`), or `null` for an ordinary note. */
export function readMirrorMeta(content: string): MirrorMeta | null {
  const split = splitFrontmatter(content);
  const id = split.data.llg_id;
  const type = split.data.llg_type;
  if (typeof id !== 'string' || id === '' || typeof type !== 'string') return null;
  return { llgId: id, llgType: type, frontmatter: split.data };
}

const MILESTONE_LINE = /^[ \t]*[-*][ \t]+\[([ xX])\][ \t]+.*\^llg-([A-Za-z0-9-]+)[ \t]*$/;

/** Checkbox state of every generated milestone line, by milestone id. */
export function readMilestoneChecks(content: string): Map<string, boolean> {
  const split = splitFrontmatter(content);
  const found = zone(split.body);
  const checks = new Map<string, boolean>();
  if (!found) return checks;
  for (const line of found.generated.split(/\r?\n/)) {
    const match = MILESTONE_LINE.exec(line);
    if (match?.[2]) checks.set(match[2], match[1] !== ' ');
  }
  return checks;
}

/** The user's free text below the end marker. */
export function readUserZone(content: string): string {
  const found = zone(splitFrontmatter(content).body);
  return found ? found.after : splitFrontmatter(content).body;
}
