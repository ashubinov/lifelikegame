/**
 * Builds the `ProposalWorld` — the ids a proposal may point at — from the database. The proposal
 * tools use it to validate what the model asks for, and the applier uses it again right before
 * writing, because the data may have changed since the proposal was made.
 */
import type { Repositories } from '@/db/instance';
import { operationRefs, isTempId, type ProposalOperation } from '@/domain/ai/operations';
import type { ProposalWorld } from '@/domain/ai/validate';
import type { LogicalDate } from '@/domain/time';

type WorldRepos = Pick<Repositories, 'goals' | 'habits' | 'skills' | 'areas' | 'tasks'>;

export async function buildWorld(
  repos: WorldRepos,
  today: LogicalDate,
  operations: readonly ProposalOperation[],
): Promise<ProposalWorld> {
  const taskIds = new Set<string>();
  for (const op of operations) {
    for (const use of operationRefs(op)) {
      if (use.kind === 'task' && !isTempId(use.ref)) taskIds.add(use.ref);
    }
  }
  const goals = await repos.goals.listLive();
  const milestones = await repos.goals.listAllMilestones();
  const habits = await repos.habits.list();
  const trees = await repos.skills.listTrees();
  const skills = await repos.skills.listSkills();
  const edges = await repos.skills.listEdges();
  const areas = await repos.areas.list();
  const tasks = taskIds.size > 0 ? await repos.tasks.getMany([...taskIds]) : [];

  return {
    today,
    goals: new Set(goals.map((goal) => goal.id)),
    milestones: new Map(
      milestones.filter((m) => m.deletedAt === null).map((m) => [m.id, m.goalId] as const),
    ),
    tasks: new Map(tasks.filter((t) => t.deletedAt === null).map((t) => [t.id, t.status] as const)),
    habits: new Set(habits.map((habit) => habit.id)),
    trees: new Set(trees.map((tree) => tree.id)),
    skills: new Map(skills.map((skill) => [skill.id, skill.treeId] as const)),
    skillEdges: edges,
    areaNames: new Set(areas.map((area) => area.name.trim().toLowerCase())),
  };
}
