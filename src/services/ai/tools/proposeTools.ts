/**
 * Proposal tools (docs/ai/tools-and-proposals.md "Proposal (write) tools"). They do NOT write: each
 * call validates its input and appends operations to the draft of the current assistant turn. At
 * the end of the turn the draft becomes a pending proposal the user reviews.
 *
 * A call that fails validation adds nothing and answers with precise errors, so the model can fix
 * the call in the same turn.
 */
import { z } from 'zod';
import {
  achievementItem,
  describeZodError,
  edgeItem,
  goalItem,
  goalUpdateItem,
  habitItem,
  memoryItem,
  milestoneItem,
  noteItem,
  operationSchema,
  skillItem,
  taskItem,
  taskStatusItem,
  taskUpdateItem,
  treeItem,
  type ProposalOperation,
} from '@/domain/ai/operations';
import { missingAreaNames, validateOperations } from '@/domain/ai/validate';
import { buildWorld } from '../world';
import { defineTool, type ToolEnv } from './registry';

const proposalTitle = z
  .string()
  .trim()
  .max(120)
  .optional()
  .describe('A short title for the whole proposal');

/** Validates `raw` operations, adds them to the draft and tells the model how it went. */
async function submit(env: ToolEnv, raw: readonly Record<string, unknown>[], title?: string) {
  const ops: ProposalOperation[] = [];
  for (const [index, item] of raw.entries()) {
    const parsed = operationSchema.safeParse(item);
    if (!parsed.success) {
      return {
        ok: false,
        errors: [`item ${String(index + 1)}: ${describeZodError(parsed.error)}`],
        hint: 'Nothing was added. Fix the call and send it again.',
      };
    }
    ops.push(parsed.data);
  }

  // A goal in an area that does not exist yet brings the area along as its own operation.
  const known = new Set(
    (await env.repos.areas.list()).map((area) => area.name.trim().toLowerCase()),
  );
  for (const op of env.draft.ops) {
    if (op.op === 'create_area') known.add(op.name.trim().toLowerCase());
  }
  const areas = missingAreaNames(ops, known).map((name): ProposalOperation => ({
    op: 'create_area',
    name,
  }));
  const all = [...areas, ...ops];

  const world = await buildWorld(env.repos, env.today, all);
  const problems = validateOperations(env.draft.ops, all, world);
  if (problems.length > 0) {
    return {
      ok: false,
      errors: problems,
      hint: 'Nothing was added. Fix the call and send it again.',
    };
  }
  env.draft.add(all);
  if (title && env.draft.title === '') env.draft.title = title;
  return {
    ok: true,
    added: all.length,
    operationsInProposal: env.draft.ops.length,
    note: 'Proposed, not applied: the user reviews and applies it. Do not say it was created.',
  };
}

const tag = <T extends string>(op: T, item: Record<string, unknown>) => ({ op, ...item });

/** Milestones are numbered by `order`; keep the model's intent but stay stable for ties. */
function byOrder<T extends { order?: number | null | undefined }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) => (a.item.order ?? a.index + 1) - (b.item.order ?? b.index + 1) || a.index - b.index,
    )
    .map(({ item }) => item);
}

export const proposeCreateGoal = defineTool({
  name: 'propose_create_goal',
  kind: 'propose',
  description:
    'Propose one new goal. Give it a temp id like "$g1"; milestones, tasks, habits and skill trees refer to that id.',
  args: goalItem.extend({ proposalTitle }),
  run({ proposalTitle: title, ...item }, env) {
    return submit(env, [tag('create_goal', item)], title);
  },
});

export const proposeCreateMilestones = defineTool({
  name: 'propose_create_milestones',
  kind: 'propose',
  description:
    'Propose 3-7 ordered milestones of a goal (a temp id or the id of an existing goal).',
  args: z.object({ milestones: z.array(milestoneItem).min(1).max(12), proposalTitle }),
  run({ milestones, proposalTitle: title }, env) {
    return submit(
      env,
      byOrder(milestones).map((item) => tag('create_milestone', item)),
      title,
    );
  },
});

export const proposeCreateTasks = defineTool({
  name: 'propose_create_tasks',
  kind: 'propose',
  description:
    'Propose new tasks (at most 40 per call). Each starts with a verb, takes up to 2 hours and is linked to a goal, milestone and skills where it fits.',
  args: z.object({ tasks: z.array(taskItem).min(1).max(40), proposalTitle }),
  run({ tasks, proposalTitle: title }, env) {
    return submit(
      env,
      tasks.map((item) => tag('create_task', item)),
      title,
    );
  },
});

export const proposeUpdateTask = defineTool({
  name: 'propose_update_task',
  kind: 'propose',
  description:
    'Propose changes to existing open tasks: reschedule, change difficulty or estimate, link to a goal.',
  args: z.object({ updates: z.array(taskUpdateItem).min(1).max(30), proposalTitle }),
  run({ updates, proposalTitle: title }, env) {
    return submit(
      env,
      updates.map((item) => tag('update_task', item)),
      title,
    );
  },
});

export const proposeCompleteOrCancelTask = defineTool({
  name: 'propose_complete_or_cancel_task',
  kind: 'propose',
  description:
    'Propose cancelling open tasks that no longer make sense. You can only cancel; completing a task is always the user’s own action.',
  args: z.object({ tasks: z.array(taskStatusItem).min(1).max(20), proposalTitle }),
  run({ tasks, proposalTitle: title }, env) {
    return submit(
      env,
      tasks.map((item) => tag('set_task_status', item)),
      title,
    );
  },
});

export const proposeCreateHabit = defineTool({
  name: 'propose_create_habit',
  kind: 'propose',
  description: 'Propose 1-3 habits (recurring actions with a schedule).',
  args: z.object({ habits: z.array(habitItem).min(1).max(5), proposalTitle }),
  run({ habits, proposalTitle: title }, env) {
    return submit(
      env,
      habits.map((item) => tag('create_habit', item)),
      title,
    );
  },
});

export const proposeCreateSkillTree = defineTool({
  name: 'propose_create_skill_tree',
  kind: 'propose',
  description:
    'Propose a new skill tree with a temp id like "$t1". Skills are added with propose_create_skills.',
  args: treeItem.extend({ proposalTitle }),
  run({ proposalTitle: title, ...item }, env) {
    return submit(env, [tag('create_skill_tree', item)], title);
  },
});

export const proposeCreateSkills = defineTool({
  name: 'propose_create_skills',
  kind: 'propose',
  description:
    'Propose skills of a tree (6-20, each with a temp id like "$s1") and the prerequisite edges between them. The graph must stay acyclic.',
  args: z.object({
    skills: z.array(skillItem).min(1).max(25),
    edges: z.array(edgeItem).max(40).optional(),
    proposalTitle,
  }),
  run({ skills, edges, proposalTitle: title }, env) {
    return submit(
      env,
      [
        ...skills.map((item) => tag('create_skill', item)),
        ...(edges ?? []).map((item) => tag('create_skill_edge', item)),
      ],
      title,
    );
  },
});

export const proposeCreateAchievements = defineTool({
  name: 'propose_create_achievements',
  kind: 'propose',
  description:
    'Propose achievements. Each criteria must be valid criteria DSL; refer to goals, skills and trees by temp id or real id.',
  args: z.object({ achievements: z.array(achievementItem).min(1).max(10), proposalTitle }),
  run({ achievements, proposalTitle: title }, env) {
    return submit(
      env,
      achievements.map((item) => tag('create_achievement', item)),
      title,
    );
  },
});

export const proposeUpdateGoal = defineTool({
  name: 'propose_update_goal',
  kind: 'propose',
  description: 'Propose changes to an existing goal (dates, wording, priority, size).',
  args: goalUpdateItem.extend({ proposalTitle }),
  run({ proposalTitle: title, ...item }, env) {
    return submit(env, [tag('update_goal', item)], title);
  },
});

export const proposeCreateNote = defineTool({
  name: 'propose_create_note',
  kind: 'propose',
  description:
    'Propose a Markdown note. The path is relative to the app notes folder, e.g. "Notes/Plan.md".',
  args: noteItem.extend({ proposalTitle }),
  run({ proposalTitle: title, ...item }, env) {
    return submit(env, [tag('create_note', item)], title);
  },
});

export const proposeMemoryUpdate = defineTool({
  name: 'propose_memory_update',
  kind: 'propose',
  description:
    'Propose remembering (add) or forgetting (remove) short facts about the user, e.g. "Works until 18:00".',
  args: memoryItem.extend({ proposalTitle }),
  run({ proposalTitle: title, ...item }, env) {
    return submit(env, [tag('memory_update', item)], title);
  },
});

export const PROPOSE_TOOLS = [
  proposeCreateGoal,
  proposeCreateMilestones,
  proposeCreateTasks,
  proposeUpdateTask,
  proposeCompleteOrCancelTask,
  proposeCreateHabit,
  proposeCreateSkillTree,
  proposeCreateSkills,
  proposeCreateAchievements,
  proposeUpdateGoal,
  proposeCreateNote,
  proposeMemoryUpdate,
];
