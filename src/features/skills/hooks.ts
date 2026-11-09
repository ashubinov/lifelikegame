/**
 * Query hooks for the skill screens. ONE snapshot query feeds the tree list, the canvas, the list
 * view and the detail panel; per-skill extras (linked tasks, XP history) are small separate queries.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getRepos } from '@/db/instance';
import type { LinkedTask } from '@/db/repositories/skillsRepo';
import { SKILLS_ROOT } from '@/services/queryInvalidation';
import { addDays } from '@/domain/time';
import type { Skill, SkillLink } from '@/domain/skills/types';
import type { SkillStatus } from '@/domain/skills/state';
import { useSetting } from '../settings/hooks';
import { useToday } from '../tasks/useToday';
import { loadSkillsSnapshot, type SkillsSnapshot, type TreeView } from './load';

export type { LinkedTask };

export const skillKeys = {
  snapshot: (...deps: unknown[]) => [SKILLS_ROOT, 'snapshot', ...deps] as const,
  tasks: (skillId: string) => [SKILLS_ROOT, 'tasks', skillId] as const,
  habits: (skillId: string) => [SKILLS_ROOT, 'habits', skillId] as const,
  history: (skillId: string, from: string) => [SKILLS_ROOT, 'history', skillId, from] as const,
  taskLinks: (taskId: string) => [SKILLS_ROOT, 'task-links', taskId] as const,
  goalSkills: (goalId: string) => [SKILLS_ROOT, 'goal-skills', goalId] as const,
};

/** All trees, skills and statuses. `undefined` until the first load finishes. */
export function useSkillsSnapshot(): SkillsSnapshot | undefined {
  const curve = useSetting('xp.skill_curve');
  return useQuery({
    queryKey: skillKeys.snapshot(curve),
    queryFn: () => loadSkillsSnapshot(getRepos(), curve),
    placeholderData: keepPreviousData,
  }).data;
}

export function useTreeView(treeId: string | null): TreeView | undefined {
  const snapshot = useSkillsSnapshot();
  return useMemo(() => snapshot?.trees.find((view) => view.tree.id === treeId), [snapshot, treeId]);
}

export interface SkillEntry {
  skill: Skill;
  status: SkillStatus;
  treeName: string;
  treeColor: string | null;
}

/** Every skill with its status and tree, in tree order (what the pickers list). */
export function useSkillEntries(): SkillEntry[] {
  const snapshot = useSkillsSnapshot();
  return useMemo(() => {
    if (!snapshot) return [];
    return snapshot.trees.flatMap((view) =>
      view.skills.flatMap((skill) => {
        const status = snapshot.statuses.get(skill.id);
        return status
          ? [{ skill, status, treeName: view.tree.name, treeColor: view.tree.color }]
          : [];
      }),
    );
  }, [snapshot]);
}

/** The skills linked to a task (own links only), with their weights. */
export function useTaskSkillLinks(taskId: string): SkillLink[] | undefined {
  return useQuery({
    queryKey: skillKeys.taskLinks(taskId),
    queryFn: async () => (await getRepos().skills.taskSkills([taskId])).get(taskId) ?? [],
  }).data;
}

/** Skill ids a goal develops. */
export function useGoalSkillIds(goalId: string): string[] | undefined {
  return useQuery({
    queryKey: skillKeys.goalSkills(goalId),
    queryFn: () => getRepos().skills.goalSkillIds(goalId),
  }).data;
}

/** Tasks that feed a skill: open first, then done, newest first. */
export function useSkillTasks(skillId: string): LinkedTask[] | undefined {
  return useQuery({
    queryKey: skillKeys.tasks(skillId),
    queryFn: () => getRepos().skills.tasksOfSkill(skillId),
  }).data;
}

export function useSkillHabits(skillId: string): { id: string; title: string }[] | undefined {
  return useQuery({
    queryKey: skillKeys.habits(skillId),
    queryFn: () => getRepos().skills.habitsOfSkill(skillId),
  }).data;
}

export const HISTORY_DAYS = 28;

/** Net XP per day for the last four weeks, oldest first, zero-filled. */
export function useSkillXpHistory(skillId: string): { date: string; xp: number }[] | undefined {
  const today = useToday();
  const from = addDays(today, -(HISTORY_DAYS - 1));
  const rows = useQuery({
    queryKey: skillKeys.history(skillId, from),
    queryFn: () => getRepos().skills.xpHistory(skillId, from),
  }).data;
  return useMemo(() => {
    if (!rows) return undefined;
    const byDate = new Map(rows.map((row) => [row.date, row.xp]));
    return Array.from({ length: HISTORY_DAYS }, (_, index) => {
      const date = addDays(from, index);
      return { date, xp: byDate.get(date) ?? 0 };
    });
  }, [rows, from]);
}
