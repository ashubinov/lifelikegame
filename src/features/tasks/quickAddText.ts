/**
 * Creating a task from one line of quick-add text outside the task lists: the global Quick Add
 * window sends its text to the main window, which owns the database. `@goal` and `^skill` are
 * recognised only when they name a real goal / skill (otherwise the word stays in the title),
 * exactly like the quick-add bar.
 */
import type { Repositories } from '@/db/instance';
import { resolveGoal } from '@/domain/goals/match';
import { parseQuickAdd, type QuickAddResult } from '@/domain/parse/quickAdd';
import type { Settings } from '@/domain/settings/schema';
import { resolveSkill } from '@/domain/skills/match';
import type { LogicalDate } from '@/domain/time';
import type { Task } from '@/domain/tasks/types';

export interface ParsedQuickAdd {
  parsed: QuickAddResult;
  goalId: string | null;
  skillIds: string[];
}

export async function parseWithLinks(
  repos: Pick<Repositories, 'goals' | 'skills'>,
  text: string,
  today: LogicalDate,
  settings: Pick<Settings, 'general.week_start'>,
): Promise<ParsedQuickAdd> {
  const goals = (await repos.goals.listLive()).filter(
    (goal) => goal.status === 'active' || goal.status === 'paused',
  );
  const skills = await repos.skills.listSkills();
  const context = { today, weekStart: settings['general.week_start'] };
  let ignore: ReadonlySet<string> = new Set();
  let parsed = parseQuickAdd(text, context);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    parsed = parseQuickAdd(text, { ...context, ignore });
    const unknown = parsed.tokens.find(
      (token) =>
        (token.kind === 'goal' && !resolveGoal(String(token.value), goals)) ||
        (token.kind === 'skill' && !resolveSkill(String(token.value), skills)),
    );
    if (!unknown) break;
    ignore = new Set([...ignore, unknown.raw.toLowerCase()]);
  }
  const goal = parsed.goalQuery === null ? undefined : resolveGoal(parsed.goalQuery, goals);
  const skillIds = [
    ...new Set(
      parsed.skillQueries.flatMap((query) => {
        const skill = resolveSkill(query, skills);
        return skill ? [skill.id] : [];
      }),
    ),
  ];
  return { parsed, goalId: goal?.id ?? null, skillIds };
}

export async function createTaskFromText(
  deps: {
    repos: Pick<Repositories, 'goals' | 'skills'>;
    create: (
      parsed: QuickAddResult,
      options: {
        defaultDate: LogicalDate | null;
        goalId: string | null;
        skills: { skillId: string }[];
      },
      today: LogicalDate,
    ) => Promise<Task | undefined>;
  },
  text: string,
  today: LogicalDate,
  settings: Pick<Settings, 'general.week_start' | 'tasks.quick_add_default_date'>,
): Promise<Task | undefined> {
  const { parsed, goalId, skillIds } = await parseWithLinks(deps.repos, text, today, settings);
  if (!parsed.title) return undefined;
  return deps.create(
    parsed,
    {
      defaultDate: settings['tasks.quick_add_default_date'] === 'today' ? today : null,
      goalId,
      skills: skillIds.map((skillId) => ({ skillId })),
    },
    today,
  );
}
