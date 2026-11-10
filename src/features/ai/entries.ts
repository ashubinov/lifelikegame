/**
 * The entry points across the app (docs/ai/agent.md "Where it appears"): each starts a conversation
 * in a specific mode with an opening message the app prepares, in the language of the interface.
 */
import { getI18n } from '@/i18n';
import { aiActions } from './actions';
import { useAskAi } from './askStore';

const t = (key: string, options?: Record<string, unknown>): string =>
  (getI18n().t as unknown as (key: string, options?: Record<string, unknown>) => string)(
    key,
    options,
  );

export const aiEntries = {
  /** "New goal with AI": asks what the person wants first. */
  newGoal: (): void => {
    useAskAi.getState().show({ mode: 'goal_interview' });
  },

  /** "AI: build a tree": asks what to learn (or uses the goal it was opened from). */
  buildTree: (goal?: { id: string; title: string }): void => {
    useAskAi.getState().show({
      mode: 'skill_tree_builder',
      ...(goal ? { contextType: 'goal' as const, contextId: goal.id } : {}),
    });
  },

  /** "AI: suggest next skills" for one tree. */
  suggestNextSkills: (tree: { id: string; name: string }): Promise<unknown> =>
    aiActions.start({
      mode: 'skill_tree_builder',
      contextType: 'skill_tree',
      contextId: tree.id,
      text: t('ai:entry.next_skills', { name: tree.name }),
    }),

  /** "AI: suggest achievements" for everything, or for a goal or a tree. */
  suggestAchievements: (
    scope?:
      | { kind: 'goal'; id: string; title: string }
      | { kind: 'skill_tree'; id: string; name: string },
  ): Promise<unknown> =>
    aiActions.start({
      mode: 'achievement_designer',
      ...(scope ? { contextType: scope.kind, contextId: scope.id } : {}),
      text: scope
        ? t(scope.kind === 'goal' ? 'ai:entry.achievements_goal' : 'ai:entry.achievements_tree', {
            name: scope.kind === 'goal' ? scope.title : scope.name,
          })
        : t('ai:entry.achievements_all'),
    }),

  /** "AI: plan my day". */
  planDay: (): Promise<unknown> =>
    aiActions.start({
      mode: 'day_planner',
      contextType: 'day_plan',
      text: t('ai:entry.plan_day'),
    }),

  /** "Analyse this goal" / "Replan with AI". */
  analyseGoal: (goal: { id: string; title: string }, replan = false): Promise<unknown> =>
    aiActions.start({
      mode: 'goal_analyst',
      contextType: 'goal',
      contextId: goal.id,
      text: t(replan ? 'ai:entry.replan_goal' : 'ai:entry.analyse_goal', { title: goal.title }),
    }),

  /** "AI: break down" a task (the id is in the message so the model can read it). */
  breakDown: (task: { id: string; title: string }): Promise<unknown> =>
    aiActions.start({
      mode: 'task_breakdown',
      text: t('ai:entry.break_down', { title: task.title, id: task.id }),
    }),

  /** "Weekly AI summary". */
  weeklySummary: (): Promise<unknown> =>
    aiActions.start({
      mode: 'weekly_review',
      contextType: 'review',
      text: t('ai:entry.weekly'),
    }),

  /** "AI: suggest habits for my goals". */
  suggestHabits: (): Promise<unknown> =>
    aiActions.start({ mode: 'chat', text: t('ai:entry.habits') }),
};
