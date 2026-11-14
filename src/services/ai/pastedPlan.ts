/**
 * Pasted plans (docs/ai/tools-and-proposals.md "Pasted plans"): the answer of a chatbot site
 * becomes an ordinary pending proposal in its own conversation, so it gets the same review card,
 * per-item selection, validation at apply time and undo as a proposal of the built-in agent.
 */
import type { Repositories } from '@/db/instance';
import type { ProposalOperation } from '@/domain/ai/operations';
import { parsePastedPlan, type PastedPlanProblem } from '@/domain/ai/pastedPlan';
import { missingAreaNames, validateOperationsDetailed } from '@/domain/ai/validate';
import type { LogicalDate } from '@/domain/time';
import { pastePlanPrompt } from './prompts/pastePlan';
import { buildWorld } from './world';

type PlanRepos = Pick<Repositories, 'goals' | 'habits' | 'skills' | 'areas' | 'tasks' | 'inTx'>;

export type PastedPlanOutcome =
  | { ok: true; conversationId: string; proposalId: string; operations: number }
  | { ok: false; problems: PastedPlanProblem[] };

export interface PastedPlanLabels {
  /** The conversation title when the plan has none. */
  defaultTitle: string;
  /** The message above the card when the plan has no summary. */
  defaultSummary: string;
}

/** Checks a pasted plan against the user's data; when it is valid, stores it as a pending proposal. */
export async function addPastedPlan(
  repos: PlanRepos,
  text: string,
  today: LogicalDate,
  labels: PastedPlanLabels,
): Promise<PastedPlanOutcome> {
  const plan = parsePastedPlan(text);
  if (!plan.ok) return plan;

  // A goal in an area that does not exist yet brings the area along, as with the agent.
  const known = new Set((await repos.areas.list()).map((area) => area.name.trim().toLowerCase()));
  const areas = missingAreaNames(plan.operations, known).map((name): ProposalOperation => ({
    op: 'create_area',
    name,
  }));
  const operations = [...areas, ...plan.operations];

  const world = await buildWorld(repos, today, operations);
  const problems = validateOperationsDetailed([], operations, world);
  if (problems.length > 0) {
    return {
      ok: false,
      problems: problems.map((problem) => ({ code: 'invalid_plan', detail: problem.message })),
    };
  }

  const title = plan.title || labels.defaultTitle;
  return repos.inTx(async (tx) => {
    const conversation = await tx.ai.insertConversation({ mode: 'chat', title });
    const message = await tx.ai.insertMessage({
      conversationId: conversation.id,
      role: 'assistant',
      content: plan.summary || labels.defaultSummary,
    });
    const proposal = await tx.ai.insertProposal({
      conversationId: conversation.id,
      title,
      summary: plan.summary,
      operations,
    });
    await tx.ai.setMessageProposal(message.id, proposal.id);
    return {
      ok: true,
      conversationId: conversation.id,
      proposalId: proposal.id,
      operations: operations.length,
    };
  });
}

/** The instruction for a chatbot site, with the user's goals and skill trees to attach to. */
export async function buildPastePlanPrompt(
  repos: Pick<Repositories, 'goals' | 'skills' | 'areas'>,
  input: { language: string; today: LogicalDate; dailyCapacityMinutes: number },
): Promise<string> {
  const [areas, goals, trees, skills] = await Promise.all([
    repos.areas.list(),
    repos.goals.listLive(),
    repos.skills.listTrees(),
    repos.skills.listSkills(),
  ]);
  return pastePlanPrompt({
    ...input,
    areas: areas.map((area) => area.name),
    goals: goals.map((goal) => ({ id: goal.id, title: goal.title })),
    trees: trees.map((tree) => ({ id: tree.id, name: tree.name })),
    skills: skills.map((skill) => ({ id: skill.id, name: skill.name, treeId: skill.treeId })),
  });
}
