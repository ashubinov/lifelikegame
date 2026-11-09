/**
 * Starter skill trees (docs/features/skill-tree.md "Skills page"). The structure lives here; the
 * names come from i18n (`skills:templates.<id>.*`) when a tree is created from a template.
 */
import type { NewSkillInput } from './types';

export interface TemplateSkill {
  key: string;
  icon: string;
  maxLevel?: number;
}

export interface TemplateEdge {
  from: string;
  to: string;
  level?: number;
}

export interface SkillTemplate {
  id: string;
  icon: string;
  color: string;
  skills: readonly TemplateSkill[];
  edges: readonly TemplateEdge[];
}

export const SKILL_TEMPLATES: readonly SkillTemplate[] = [
  {
    id: 'programming',
    icon: 'code',
    color: '#6b8afd',
    skills: [
      { key: 'syntax', icon: 'code' },
      { key: 'types', icon: 'layers' },
      { key: 'functions', icon: 'puzzle' },
      { key: 'data', icon: 'database' },
      { key: 'errors', icon: 'shield' },
      { key: 'tooling', icon: 'wrench' },
      { key: 'projects', icon: 'rocket' },
    ],
    edges: [
      { from: 'syntax', to: 'types', level: 2 },
      { from: 'syntax', to: 'functions', level: 2 },
      { from: 'types', to: 'data', level: 2 },
      { from: 'functions', to: 'data', level: 2 },
      { from: 'functions', to: 'errors', level: 3 },
      { from: 'data', to: 'tooling', level: 3 },
      { from: 'errors', to: 'projects', level: 3 },
      { from: 'tooling', to: 'projects', level: 3 },
    ],
  },
  {
    id: 'language',
    icon: 'languages',
    color: '#4fb8a5',
    skills: [
      { key: 'basics', icon: 'book-open' },
      { key: 'pronunciation', icon: 'mic' },
      { key: 'vocabulary', icon: 'library' },
      { key: 'grammar', icon: 'pencil' },
      { key: 'listening', icon: 'headphones' },
      { key: 'speaking', icon: 'message-circle' },
      { key: 'writing', icon: 'pen-line' },
    ],
    edges: [
      { from: 'basics', to: 'pronunciation', level: 2 },
      { from: 'basics', to: 'vocabulary', level: 2 },
      { from: 'basics', to: 'grammar', level: 2 },
      { from: 'pronunciation', to: 'listening', level: 3 },
      { from: 'vocabulary', to: 'listening', level: 3 },
      { from: 'vocabulary', to: 'speaking', level: 3 },
      { from: 'grammar', to: 'speaking', level: 3 },
      { from: 'grammar', to: 'writing', level: 3 },
    ],
  },
  {
    id: 'fitness',
    icon: 'dumbbell',
    color: '#d9667a',
    skills: [
      { key: 'mobility', icon: 'move' },
      { key: 'habit', icon: 'repeat' },
      { key: 'strength', icon: 'dumbbell' },
      { key: 'cardio', icon: 'heart-pulse' },
      { key: 'nutrition', icon: 'apple' },
      { key: 'endurance', icon: 'timer' },
    ],
    edges: [
      { from: 'mobility', to: 'strength', level: 2 },
      { from: 'habit', to: 'strength', level: 2 },
      { from: 'habit', to: 'cardio', level: 2 },
      { from: 'habit', to: 'nutrition', level: 2 },
      { from: 'cardio', to: 'endurance', level: 3 },
      { from: 'strength', to: 'endurance', level: 3 },
    ],
  },
  {
    id: 'instrument',
    icon: 'music',
    color: '#a073d8',
    skills: [
      { key: 'basics', icon: 'music' },
      { key: 'notes', icon: 'file-music' },
      { key: 'rhythm', icon: 'timer' },
      { key: 'chords', icon: 'layers' },
      { key: 'scales', icon: 'trending-up' },
      { key: 'repertoire', icon: 'star' },
    ],
    edges: [
      { from: 'basics', to: 'notes', level: 2 },
      { from: 'basics', to: 'rhythm', level: 2 },
      { from: 'notes', to: 'chords', level: 3 },
      { from: 'rhythm', to: 'chords', level: 3 },
      { from: 'notes', to: 'scales', level: 3 },
      { from: 'chords', to: 'repertoire', level: 3 },
      { from: 'scales', to: 'repertoire', level: 3 },
    ],
  },
  {
    id: 'drawing',
    icon: 'palette',
    color: '#e08a4f',
    skills: [
      { key: 'lines', icon: 'pencil' },
      { key: 'shapes', icon: 'shapes' },
      { key: 'perspective', icon: 'box' },
      { key: 'light', icon: 'sun' },
      { key: 'color', icon: 'palette' },
      { key: 'anatomy', icon: 'user' },
      { key: 'composition', icon: 'layout-grid' },
    ],
    edges: [
      { from: 'lines', to: 'shapes', level: 2 },
      { from: 'shapes', to: 'perspective', level: 3 },
      { from: 'shapes', to: 'light', level: 3 },
      { from: 'light', to: 'color', level: 3 },
      { from: 'shapes', to: 'anatomy', level: 4 },
      { from: 'perspective', to: 'composition', level: 3 },
      { from: 'color', to: 'composition', level: 3 },
    ],
  },
  {
    id: 'speaking',
    icon: 'mic',
    color: '#d6a84a',
    skills: [
      { key: 'structure', icon: 'list-tree' },
      { key: 'voice', icon: 'mic' },
      { key: 'body', icon: 'user' },
      { key: 'story', icon: 'book-open' },
      { key: 'questions', icon: 'message-circle' },
      { key: 'stage', icon: 'star' },
    ],
    edges: [
      { from: 'structure', to: 'story', level: 2 },
      { from: 'voice', to: 'stage', level: 3 },
      { from: 'body', to: 'stage', level: 3 },
      { from: 'story', to: 'questions', level: 3 },
      { from: 'story', to: 'stage', level: 3 },
    ],
  },
];

export function findTemplate(id: string): SkillTemplate | undefined {
  return SKILL_TEMPLATES.find((template) => template.id === id);
}

/** A template as concrete skill inputs, named by `nameOf(key)`; edges refer to input indexes. */
export function expandTemplate(
  template: SkillTemplate,
  nameOf: (key: string) => string,
): {
  skills: (NewSkillInput & { name: string })[];
  edges: { from: number; to: number; level: number }[];
} {
  const index = new Map(template.skills.map((skill, i) => [skill.key, i]));
  const skills = template.skills.map((skill) => ({
    name: nameOf(skill.key),
    icon: skill.icon,
    color: template.color,
    maxLevel: skill.maxLevel ?? 10,
  }));
  const edges = template.edges.flatMap((edge) => {
    const from = index.get(edge.from);
    const to = index.get(edge.to);
    return from === undefined || to === undefined ? [] : [{ from, to, level: edge.level ?? 1 }];
  });
  return { skills, edges };
}
