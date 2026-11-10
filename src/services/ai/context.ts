/**
 * Context assembly (docs/ai/agent.md "Context assembly"): the compact JSON that goes with every
 * request — who the user is, what today looks like, the active goals, the skill trees and today's
 * tasks. Anything bigger is fetched by the model through read tools.
 */
import type { AiContextType, AiMode } from '@/domain/ai/types';
import { estimateTokens } from '@/domain/ai/text';
import { loadProgress } from '@/features/gamification/progress';
import { loadGoalsSnapshot } from '@/features/goals/load';
import { loadSkillsSnapshot } from '@/features/skills/load';
import { skillCurveFromSettings } from '@/features/gamification/rules';
import { getGoal, listSkillTrees } from './tools/readTools';
import type { ToolEnv } from './tools/registry';
import { toolsFor } from './tools/toolsets';

export interface AiContext {
  /** The JSON placed in `<user_context>`. */
  json: string;
  tokens: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Active goals shown in the base context (the rest is available through `list_goals`). */
export const CONTEXT_GOALS = 10;
export const CONTEXT_TREES = 5;
export const CONTEXT_TASKS = 20;

export interface ConversationFocus {
  contextType: AiContextType | null;
  contextId: string | null;
}

export async function assembleContext(env: ToolEnv, focus: ConversationFocus): Promise<AiContext> {
  const { repos, settings, today } = env;
  const [profile, progress, goals, open, trees] = await Promise.all([
    repos.profile.get(),
    loadProgress(repos, settings, today),
    loadGoalsSnapshot(repos, { settings, today, timeZone: env.timeZone }),
    repos.tasks.listOpenTopLevel(),
    loadSkillsSnapshot(repos, skillCurveFromSettings(settings)),
  ]);

  const planned = open.filter((task) => task.scheduledDate === today);
  const areaName = new Map(goals.areas.map((area) => [area.id, area.name]));
  const body: Record<string, unknown> = {
    user: {
      name: profile.displayName || null,
      level: progress.level.level,
      streak: progress.streak.current,
      ...(settings['ai.share_bio'] && profile.bio ? { bio: profile.bio.slice(0, 500) } : {}),
    },
    today: {
      date: today,
      capacityMinutes: settings['tasks.daily_capacity_minutes'],
      plannedMinutes: planned.reduce((sum, task) => sum + (task.estimateMinutes ?? 0), 0),
      dayStartHour: settings['general.day_start_hour'],
    },
    activeGoals: goals.goals
      .filter((goal) => goal.status === 'active')
      .slice(0, CONTEXT_GOALS)
      .map((goal) => {
        const view = goals.views.get(goal.id);
        return {
          id: goal.id,
          title: goal.title,
          area: areaName.get(goal.areaId ?? '') ?? null,
          progress: round(view?.progress ?? 0),
          pace: view?.pace?.status ?? null,
          targetDate: goal.targetDate,
          nextMilestone: view?.nextMilestone?.title ?? null,
        };
      }),
    skillTrees: trees.trees.slice(0, CONTEXT_TREES).map((view) => ({
      id: view.tree.id,
      name: view.tree.name,
      progress: round(view.stats.progress),
    })),
    todayTasks: planned.slice(0, CONTEXT_TASKS).map((task) => task.title),
  };

  // The conversation's own subject (a goal page, a tree) rides along automatically.
  if (focus.contextType === 'goal' && focus.contextId) {
    body.focusGoal = await getGoal.run({ goalId: focus.contextId }, env);
  } else if (focus.contextType === 'skill_tree' && focus.contextId) {
    const all = (await listSkillTrees.run({}, env)) as { id: string }[];
    body.focusSkillTree = all.find((tree) => tree.id === focus.contextId) ?? null;
  }

  const json = JSON.stringify(body);
  return { json, tokens: estimateTokens(json) };
}

/** What the "Что отправляется в ИИ" panel shows (docs/ai/agent.md "Conversation UX"). */
export interface OutgoingPreview {
  contextJson: string;
  memory: string;
  tools: string[];
  notesContentShared: boolean;
  reviewsShared: boolean;
  bioShared: boolean;
  /** Estimated size of the context block, in tokens. */
  contextTokens: number;
}

export async function previewOutgoing(
  env: ToolEnv,
  focus: ConversationFocus,
  mode: AiMode,
  memory: string,
): Promise<OutgoingPreview> {
  const context = await assembleContext(env, focus);
  return {
    contextJson: context.json,
    memory,
    tools: toolsFor(mode).map((tool) => tool.name),
    notesContentShared: env.settings['ai.share_notes_content'],
    reviewsShared: env.settings['ai.share_reviews'],
    bioShared: env.settings['ai.share_bio'],
    contextTokens: context.tokens,
  };
}
