/**
 * The skill service bound to the real app: the live database, the system clock, the settings
 * store, the shared bus and the shared undo stack. Components call `skillActions` (every call is
 * error-safe: failures become a toast) and never touch repositories.
 */
import { getRepos } from '@/db/instance';
import type {
  NewSkillInput,
  NewTreeInput,
  SkillLinkInput,
  SkillPatch,
  TreePatch,
} from '@/domain/skills/types';
import type { OrderedItem } from '@/domain/tasks/ordering';
import { bus } from '@/services/bus';
import { systemClock, systemTimeZone } from '@/services/clock';
import { undoStack } from '@/services/undoStack';
import { useSettingsStore } from '../settings/store';
import { reportActionError } from '../tasks/errors';
import {
  createSkillService,
  type CreateSkillOptions,
  type SkillService,
  type TemplateNames,
} from './service';

let service: SkillService | undefined;

export function getSkillService(): SkillService {
  service ??= createSkillService({
    repos: getRepos(),
    clock: systemClock,
    getSettings: () => useSettingsStore.getState().settings,
    timeZone: systemTimeZone(),
    bus,
    undo: undoStack,
  });
  return service;
}

/** Test seam. */
export function resetSkillService(): void {
  service = undefined;
}

/** Runs an action; on failure shows a toast and resolves `undefined` instead of throwing. */
async function safely<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    reportActionError(error);
    return undefined;
  }
}

export const skillActions = {
  createTree: (input: NewTreeInput) => safely(() => getSkillService().createTree(input)),
  createTreeFromTemplate: (templateId: string, names: TemplateNames) =>
    safely(() => getSkillService().createTreeFromTemplate(templateId, names)),
  updateTree: (id: string, patch: TreePatch) =>
    safely(() => getSkillService().updateTree(id, patch)),
  deleteTree: (id: string) => safely(() => getSkillService().deleteTree(id)),
  reorderTree: (items: readonly OrderedItem[], movedId: string, targetIndex: number) =>
    safely(() => getSkillService().reorderTree(items, movedId, targetIndex)),
  createSkill: (treeId: string, input: NewSkillInput, options?: CreateSkillOptions) =>
    safely(() => getSkillService().createSkill(treeId, input, options)),
  updateSkill: (id: string, patch: SkillPatch) =>
    safely(() => getSkillService().updateSkill(id, patch)),
  deleteSkill: (id: string) => safely(() => getSkillService().deleteSkill(id)),
  moveSkills: (positions: readonly { id: string; x: number; y: number }[]) =>
    safely(() => getSkillService().moveSkills(positions)),
  resetLayout: (treeId: string) => safely(() => getSkillService().resetLayout(treeId)),
  addEdge: (from: string, to: string, requiredLevel?: number) =>
    safely(() => getSkillService().addEdge(from, to, requiredLevel)),
  setEdgeLevel: (edgeId: string, level: number) =>
    safely(() => getSkillService().setEdgeLevel(edgeId, level)),
  removeEdge: (edgeId: string) => safely(() => getSkillService().removeEdge(edgeId)),
  setResourceDone: (skillId: string, resourceId: string, done: boolean) =>
    safely(() => getSkillService().setResourceDone(skillId, resourceId, done)),
  setTaskSkills: (taskId: string, links: readonly SkillLinkInput[]) =>
    safely(() => getSkillService().setTaskSkills(taskId, links)),
  setGoalSkills: (goalId: string, skillIds: readonly string[]) =>
    safely(() => getSkillService().setGoalSkills(goalId, skillIds)),
};
