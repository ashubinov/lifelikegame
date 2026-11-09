import { z } from 'zod';
import {
  resourcesSchema,
  SKILL_SOURCES,
  type Skill,
  type SkillEdge,
  type SkillTree,
} from '@/domain/skills/types';
import { jsonColumn } from './common';

export const skillTreeRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  goal_id: z.string().nullable(),
  source: z.enum(SKILL_SOURCES),
  proposal_id: z.string().nullable(),
  sort_order: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export function mapSkillTreeRow(row: z.infer<typeof skillTreeRowSchema>): SkillTree {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    goalId: row.goal_id,
    source: row.source,
    proposalId: row.proposal_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export const skillRowSchema = z.object({
  id: z.string(),
  tree_id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  max_level: z.number().int(),
  tier: z.number().int(),
  pos_x: z.number().nullable(),
  pos_y: z.number().nullable(),
  resources: jsonColumn(resourcesSchema),
  mastery_criteria: z.string().nullable(),
  note_path: z.string().nullable(),
  source: z.enum(SKILL_SOURCES),
  proposal_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export function mapSkillRow(row: z.infer<typeof skillRowSchema>): Skill {
  return {
    id: row.id,
    treeId: row.tree_id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    maxLevel: row.max_level,
    tier: row.tier,
    posX: row.pos_x,
    posY: row.pos_y,
    resources: row.resources,
    masteryCriteria: row.mastery_criteria,
    notePath: row.note_path,
    source: row.source,
    proposalId: row.proposal_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export const skillEdgeRowSchema = z.object({
  id: z.string(),
  from_skill_id: z.string(),
  to_skill_id: z.string(),
  required_level: z.number().int(),
});

export function mapSkillEdgeRow(row: z.infer<typeof skillEdgeRowSchema>): SkillEdge {
  return {
    id: row.id,
    fromSkillId: row.from_skill_id,
    toSkillId: row.to_skill_id,
    requiredLevel: row.required_level,
  };
}
