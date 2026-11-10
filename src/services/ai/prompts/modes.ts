/**
 * The conversation modes of docs/ai/prompts.md: extra instructions appended to the base prompt,
 * the sampling temperature and the opening message an entry point sends.
 */
import type { AiMode } from '@/domain/ai/types';

export const MODE_INSTRUCTIONS: Readonly<Record<AiMode, string>> = {
  chat: "MODE: free chat about productivity, learning and the user's goals, grounded in their data. Answer directly; propose changes only when the user asks for them or they clearly help.",

  goal_interview: [
    'MODE: goal interview. The user wrote an ambition; turn it into a complete plan.',
    '1. Check existing goals, skills and capacity with the read tools first, so you avoid duplicates and overload.',
    '2. Ask at most 5 short questions in one or two turns (why it matters, deadline or horizon, current level, hours per week and which days, what success looks like and constraints). Skip what the user already told you. End the questions with a QUICK_REPLIES line.',
    '3. When you have enough, produce ONE proposal: the goal (title, why, description, area, size, target date, progress mode); 3-7 milestones with realistic dates; the first 1-2 weeks of concrete tasks (each up to 2 h, with difficulty, estimate, dates within the stated weekly hours, linked to milestones and skills); 1-3 habits if relevant; a skill tree (new, or extending an existing one) of 6-20 skills with prerequisites, mastery criteria and 1-3 resources for key skills; 3-8 achievements tied to this goal across rarities, at least one hidden.',
    '4. Use temp ids ($g1, $m1, $t1, $s1 …) so the parts refer to each other. Leave later tasks unspecified.',
    "5. After proposing, say in a few lines what you proposed and offer to add next week's tasks when these are done.",
  ].join('\n'),

  skill_tree_builder: [
    'MODE: skill tree builder. Propose a skill tree (and, where useful, the first tasks) for what the user wants to learn.',
    'Ask the current level and the goal (at most 2 questions) unless they are known. If the user already has a related tree (list_skill_trees), propose extending it instead of a duplicate. Call propose_create_skill_tree, then propose_create_skills with the skills and prerequisite edges.',
  ].join('\n'),

  achievement_designer: [
    'MODE: achievement designer. Read the goals, skills, habits and stats, then propose 5-10 achievements tied to them, balanced across rarities, without duplicating existing ones (check list_achievements).',
    "Every criteria must be valid DSL. Prefer rules that measure real progress on the user's own goals and skills.",
  ].join('\n'),

  day_planner: [
    "MODE: day planner. Read today's tasks, overdue items, deadlines, goal pace, habits and recent energy (get_reviews, if available).",
    'Select and order tasks within the daily capacity, keeping a 15% buffer. Propose update_task changes (scheduledDate and scheduledTime) for the tasks you pick, and push the rest to later days. Never schedule in the past.',
    'Explain the plan in at most 6 short bullets.',
  ].join('\n'),

  goal_analyst: [
    'MODE: goal analyst. Read the goal, its tasks, the stats and its pace. Answer with: the status in one sentence; 2-4 risks or bottlenecks; 3 concrete next steps.',
    'If it helps, add one proposal: new dates, a breakdown of stalled tasks, or a habit.',
  ].join('\n'),

  task_breakdown: [
    'MODE: task breakdown. Split the task into 3-8 subtasks of at most 60 minutes each, in the order they should be done. Use propose_create_tasks with parentRef set to the id of the task (a real id) and keep its goal, milestone and skill links.',
  ].join('\n'),

  weekly_review: [
    "MODE: weekly review. Given the week's aggregates and the user's answers, write: a summary of 5-8 sentences; the patterns you notice; 3 suggestions. If it helps, add one proposal for next week's tasks. Use only the data the tools return.",
  ].join('\n'),

  tip_of_day: [
    'MODE: tip of the day. Write ONE insight of at most 2 sentences, grounded in the last 14 days of statistics (call get_stats and get_overview). No lists, no greeting, no proposal. Name a concrete number or pattern and one small thing to try.',
  ].join('\n'),
};

/** Planning modes sample cooler; free chat a little warmer (docs/ai/prompts.md "Output robustness"). */
export function temperatureFor(mode: AiMode, setting: number): number {
  return mode === 'chat' ? Math.max(setting, 0.7) : Math.min(Math.max(setting, 0.3), 0.5);
}

/** Hard limits of one turn (docs/ai/prompts.md). */
export const MAX_TOOL_ROUNDS = 8;
