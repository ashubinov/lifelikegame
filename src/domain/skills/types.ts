/**
 * Skill-tree domain types and input validation (docs/02-data-model.md "Skills",
 * docs/features/skill-tree.md).
 */
import { z } from 'zod';

export const SKILL_SOURCES = ['user', 'ai'] as const;
export type SkillSource = (typeof SKILL_SOURCES)[number];

export const RESOURCE_KINDS = ['book', 'course', 'video', 'article', 'other'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const DEFAULT_MAX_LEVEL = 10;
export const MAX_SKILL_LEVEL = 100;
export const MAX_TASK_SKILLS = 8;
export const MAX_RESOURCES = 50;

/**
 * A learning resource. `id` is not part of the documented JSON shape: it is added when the
 * resources are first saved, so a resource's XP can be tied to it even after the list is reordered.
 */
export const resourceSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  title: z.string().trim().min(1).max(200),
  url: z.string().trim().max(2000).optional(),
  kind: z.enum(RESOURCE_KINDS),
  done: z.boolean(),
});
export type SkillResource = z.infer<typeof resourceSchema>;

export const resourcesSchema = z.array(resourceSchema).max(MAX_RESOURCES);

export interface SkillTree {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  goalId: string | null;
  source: SkillSource;
  proposalId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Skill {
  id: string;
  treeId: string;
  name: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  maxLevel: number;
  tier: number;
  posX: number | null;
  posY: number | null;
  resources: SkillResource[];
  masteryCriteria: string | null;
  notePath: string | null;
  source: SkillSource;
  proposalId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** `from` is the prerequisite, `to` the dependent that needs it at `requiredLevel`. */
export interface SkillEdge {
  id: string;
  fromSkillId: string;
  toSkillId: string;
  requiredLevel: number;
}

/** A task's link to a skill; the task's XP is split between its skills by `weight`. */
export interface SkillLink {
  skillId: string;
  weight: number;
}

// ---- Validation ----------------------------------------------------------------------

const name = z.string().trim().min(1, 'Name is required').max(120);
const optionalText = z.string().max(20_000).nullable();
const icon = z.string().max(60).nullable();
const color = z.string().max(40).nullable();

const treeFields = {
  name,
  description: optionalText,
  icon,
  color,
  goalId: z.string().nullable(),
};

export const treePatchSchema = z.object(treeFields).partial().strict();
export type TreePatch = z.input<typeof treePatchSchema>;

export const newTreeSchema = z
  .object({
    ...treeFields,
    source: z.enum(SKILL_SOURCES),
    proposalId: z.string().nullable(),
  })
  .partial()
  .required({ name: true })
  .strict();
export type NewTreeInput = z.input<typeof newTreeSchema>;

const skillFields = {
  name,
  description: optionalText,
  icon,
  color,
  maxLevel: z.number().int().min(1).max(MAX_SKILL_LEVEL),
  tier: z.number().int().min(0).max(100),
  masteryCriteria: optionalText,
  resources: resourcesSchema,
};

export const skillPatchSchema = z
  .object({
    ...skillFields,
    posX: z.number().nullable(),
    posY: z.number().nullable(),
  })
  .partial()
  .strict();
export type SkillPatch = z.input<typeof skillPatchSchema>;

export const newSkillSchema = z
  .object({
    ...skillFields,
    posX: z.number().nullable(),
    posY: z.number().nullable(),
    source: z.enum(SKILL_SOURCES),
    proposalId: z.string().nullable(),
  })
  .partial()
  .required({ name: true })
  .strict();
export type NewSkillInput = z.input<typeof newSkillSchema>;

export const skillLinkSchema = z.object({
  skillId: z.string().min(1),
  weight: z.number().positive().max(100).default(1),
});
export const skillLinksSchema = z.array(skillLinkSchema).max(MAX_TASK_SKILLS);
export type SkillLinkInput = z.input<typeof skillLinkSchema>;

/** Drops duplicates (the last weight wins) and keeps the order of first appearance. */
export function normalizeLinks(links: readonly SkillLinkInput[]): SkillLink[] {
  const byId = new Map<string, SkillLink>();
  for (const link of links) {
    const parsed = skillLinkSchema.parse(link);
    byId.set(parsed.skillId, parsed);
  }
  return [...byId.values()];
}

/** A resource with a stable id (assigned once, kept afterwards). */
export function withResourceIds(
  resources: readonly SkillResource[],
  makeId: () => string,
): (SkillResource & { id: string })[] {
  return resources.map((resource) => ({ ...resource, id: resource.id ?? makeId() }));
}
