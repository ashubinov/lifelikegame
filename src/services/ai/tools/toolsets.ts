/**
 * Which tools each mode gets. Small models get confused by long tool lists, so a mode only sees
 * the tools it needs (and never more than 20).
 */
import type { AiMode } from '@/domain/ai/types';
import { PROPOSE_TOOLS } from './proposeTools';
import { READ_TOOLS } from './readTools';
import type { ToolSpec } from './registry';

export const MAX_TOOLS = 20;

const ALL_TOOLS: readonly ToolSpec[] = [...READ_TOOLS, ...PROPOSE_TOOLS];

const TOOLSET_NAMES: Readonly<Record<AiMode, readonly string[]>> = {
  chat: [
    'get_overview',
    'list_goals',
    'get_goal',
    'list_tasks',
    'list_habits',
    'list_skill_trees',
    'get_stats',
    'search_notes',
    ...PROPOSE_TOOLS.map((tool) => tool.name),
  ],
  goal_interview: [
    'get_overview',
    'list_goals',
    'list_skill_trees',
    'list_habits',
    'get_settings_for_planning',
    'get_stats',
    'propose_create_goal',
    'propose_create_milestones',
    'propose_create_tasks',
    'propose_create_habit',
    'propose_create_skill_tree',
    'propose_create_skills',
    'propose_create_achievements',
    'propose_memory_update',
  ],
  skill_tree_builder: [
    'get_overview',
    'list_goals',
    'get_goal',
    'list_skill_trees',
    'get_settings_for_planning',
    'propose_create_skill_tree',
    'propose_create_skills',
    'propose_create_tasks',
    'propose_memory_update',
  ],
  achievement_designer: [
    'get_overview',
    'list_goals',
    'list_skill_trees',
    'list_habits',
    'get_stats',
    'list_achievements',
    'propose_create_achievements',
  ],
  day_planner: [
    'get_overview',
    'list_tasks',
    'list_goals',
    'list_habits',
    'get_settings_for_planning',
    'get_reviews',
    'get_stats',
    'propose_update_task',
    'propose_complete_or_cancel_task',
  ],
  goal_analyst: [
    'get_goal',
    'list_goals',
    'list_tasks',
    'list_habits',
    'list_skill_trees',
    'get_stats',
    'get_settings_for_planning',
    'propose_update_task',
    'propose_update_goal',
    'propose_create_tasks',
    'propose_create_habit',
    'propose_complete_or_cancel_task',
  ],
  task_breakdown: [
    'list_tasks',
    'get_goal',
    'list_skill_trees',
    'get_settings_for_planning',
    'propose_create_tasks',
    'propose_update_task',
  ],
  weekly_review: [
    'get_overview',
    'get_stats',
    'list_goals',
    'list_tasks',
    'list_habits',
    'get_reviews',
    'get_settings_for_planning',
    'propose_create_tasks',
    'propose_update_task',
    'propose_update_goal',
    'propose_create_habit',
    'propose_complete_or_cancel_task',
  ],
  tip_of_day: ['get_stats', 'get_overview'],
};

export function toolsFor(mode: AiMode): ToolSpec[] {
  const names = TOOLSET_NAMES[mode];
  return names.flatMap((name) => ALL_TOOLS.filter((tool) => tool.name === name));
}

/** The read tools whose output JSON mode puts into the prompt up front (it cannot call tools). */
export function prefetchFor(mode: AiMode): string[] {
  switch (mode) {
    case 'goal_interview':
      return [
        'get_overview',
        'list_goals',
        'list_skill_trees',
        'list_habits',
        'get_settings_for_planning',
      ];
    case 'skill_tree_builder':
      return ['list_skill_trees', 'list_goals', 'get_settings_for_planning'];
    case 'achievement_designer':
      return ['list_goals', 'list_skill_trees', 'list_habits', 'list_achievements', 'get_overview'];
    case 'day_planner':
      return [
        'get_overview',
        'list_tasks',
        'list_goals',
        'list_habits',
        'get_settings_for_planning',
      ];
    case 'goal_analyst':
      return ['list_goals', 'list_tasks', 'list_habits', 'get_stats'];
    case 'task_breakdown':
      return ['list_tasks', 'list_skill_trees'];
    case 'weekly_review':
      return ['get_overview', 'get_stats', 'list_goals', 'list_tasks', 'list_habits'];
    case 'tip_of_day':
      return ['get_stats', 'get_overview'];
    case 'chat':
      return ['get_overview', 'list_goals', 'list_habits', 'list_skill_trees'];
  }
}

export function findTool(name: string): ToolSpec | undefined {
  return ALL_TOOLS.find((tool) => tool.name === name);
}
