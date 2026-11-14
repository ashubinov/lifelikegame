/**
 * The instruction the user copies into any chatbot site (ChatGPT, claude.ai, Gemini …) so that its
 * answer can be pasted back as a plan (docs/ai/tools-and-proposals.md "Pasted plans"). It describes
 * the same operations the built-in agent proposes, in English like the other prompts; the content
 * of the plan comes in the user's language.
 */
import { ACHIEVEMENT_CATEGORIES, RARITIES } from '@/domain/achievements/types';
import { MAX_OPERATIONS } from '@/domain/ai/operations';
import { GOAL_SIZES, PROGRESS_MODES } from '@/domain/goals/types';
import { HABIT_KINDS } from '@/domain/habits/types';
import { RESOURCE_KINDS } from '@/domain/skills/types';
import { DIFFICULTIES } from '@/domain/tasks/types';
import { languageName } from './base';
import { dslSummary } from './dsl';

export interface PastePlanPromptInput {
  language: string;
  /** Today in the user's logical calendar, `YYYY-MM-DD`. */
  today: string;
  dailyCapacityMinutes: number;
  /** Existing items the plan may attach to (names and ids only — no notes, no history). */
  areas: readonly string[];
  goals: readonly { id: string; title: string }[];
  trees: readonly { id: string; name: string }[];
  skills: readonly { id: string; name: string; treeId: string }[];
}

const list = (values: readonly string[]): string => values.map((v) => `"${v}"`).join('|');

/** Existing data as compact JSON lines; empty sections are left out. */
function existing(input: PastePlanPromptInput): string {
  const parts: string[] = [];
  if (input.areas.length > 0) parts.push(`Life areas: ${input.areas.join(', ')}`);
  if (input.goals.length > 0) {
    parts.push(
      'Goals:',
      ...input.goals.map((g) => `  ${JSON.stringify({ id: g.id, title: g.title })}`),
    );
  }
  if (input.trees.length > 0) {
    parts.push(
      'Skill trees:',
      ...input.trees.map((t) => `  ${JSON.stringify({ id: t.id, name: t.name })}`),
    );
  }
  if (input.skills.length > 0) {
    parts.push(
      'Skills:',
      ...input.skills.map(
        (s) => `  ${JSON.stringify({ id: s.id, name: s.name, treeId: s.treeId })}`,
      ),
    );
  }
  return parts.length > 0 ? parts.join('\n') : 'The user has no goals or skill trees yet.';
}

export function pastePlanPrompt(input: PastePlanPromptInput): string {
  return [
    'You are helping me plan a goal for LifeLikeGame, my personal goal & skill tracking app. The app imports your plan from JSON, shows it to me for review, and only then creates anything.',
    '',
    'HOW TO WORK:',
    '1. Read my goal below. If something essential is missing (deadline, current level, hours per week and which days), ask me up to 5 short questions first and wait for my answers.',
    '2. Then answer with ONE ```json code block and nothing else inside it, in the format below. Text before or after the block is fine.',
    `3. Write all titles and descriptions in ${languageName(input.language)}.`,
    '',
    `TODAY: ${input.today}. Dates are YYYY-MM-DD and must be today or later. Times are HH:mm. My daily capacity is about ${String(input.dailyCapacityMinutes)} minutes.`,
    '',
    'FORMAT:',
    '{',
    '  "title": "short name of the plan",',
    '  "summary": "2-4 sentences: what you propose and why",',
    '  "operations": [ ...operations in order... ]',
    '}',
    `At most ${String(MAX_OPERATIONS)} operations. Every item you create gets your own temp id ("$g1", "$m1", "$t1", "$s1", "$h1", "$a1"); later operations refer to it. Define an item before anything refers to it. To attach to an existing item, use its real id from MY DATA. Never invent other ids. Leave out fields you do not need (or use null).`,
    '',
    'OPERATIONS (field? = optional):',
    `{"op":"create_goal","tempId","title","why"?,"description"?,"areaName"?,"size"?:${list(GOAL_SIZES)},"priority"?:0|1|2|3,"startDate"?,"targetDate"?,"progressMode"?:${list(PROGRESS_MODES)},"metric"?:{"unit","start","target"} (only for progressMode "metric"),"parentRef"?}`,
    '{"op":"create_milestone","tempId"?,"goalRef","title","dueDate"?,"order"?:1..}',
    `{"op":"create_task","tempId"?,"title","description"?,"difficulty"?:${list(DIFFICULTIES)},"priority"?:0|1|2|3,"estimateMinutes"?,"scheduledDate"?,"scheduledTime"?,"dueDate"?,"goalRef"?,"milestoneRef"?,"skillRefs"?:[{"ref","weight"?}],"parentRef"?}`,
    `{"op":"create_habit","tempId"?,"title","description"?,"kind"?:${list(HABIT_KINDS)},"target"? (count or minutes),"schedule"?:{"type":"daily"}|{"type":"weekdays","days":[1..7]}|{"type":"times_per_week","n"}|{"type":"every_n_days","n","anchor_date"},"difficulty"?,"goalRef"?,"skillRef"?,"reminderTime"?}`,
    '{"op":"create_skill_tree","tempId","name","description"?,"icon"? (a lucide icon name),"goalRef"?}',
    `{"op":"create_skill","tempId","treeRef","name","description"?,"masteryCriteria"? (one sentence),"maxLevel"?,"icon"?,"resources"?:[{"title","url"?,"kind"?:${list(RESOURCE_KINDS)}}]}`,
    '{"op":"create_skill_edge","fromRef" (the prerequisite skill),"toRef" (the skill that needs it),"requiredLevel"?}',
    `{"op":"create_achievement","tempId"?,"title","description"?,"icon"?,"rarity":${list(RARITIES)},"category"?:${list(ACHIEVEMENT_CATEGORIES)},"criteria":{...},"hidden"?:true|false,"xpReward"?,"goalRef"?,"skillRef"?,"treeRef"?}`,
    '',
    'PLANNING RULES:',
    '- A goal plan: the goal; 3-7 milestones with realistic dates; tasks for the first 1-2 weeks only (each starts with a verb, is concrete and takes at most 2 hours, with difficulty, estimate and a date, linked to a milestone and skills); 1-3 habits if useful; a skill tree of 6-20 skills with prerequisite edges (a branching graph, not one long chain) and 1-3 real resources for key skills (never invent URLs); 3-8 achievements across rarities, at least one hidden.',
    '- Respect my capacity and the days I can work. Spread the load and leave a buffer.',
    '- Achievement titles are short and adult — no childish puns.',
    '',
    dslSummary(),
    '',
    'MY DATA:',
    existing(input),
    '',
    'MY GOAL:',
    '(describe your goal here)',
  ].join('\n');
}
