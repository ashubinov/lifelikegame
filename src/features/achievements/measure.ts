/**
 * Measuring: turns the requirements of achievement criteria into numbers. The data layer hands
 * over raw rows; this module works out logical dates and flags, builds the pure snapshot and lets
 * the calculators count (docs/features/achievements.md "Evaluation engine").
 *
 * Sections are loaded lazily and once per pass, so an event that touches only task achievements
 * never reads habits, skills or notes.
 */
import type { TxRepositories } from '@/db/instance';
import { calculateMetric, timeOfDayFlags } from '@/domain/achievements/calculate';
import type { Measured, Measurements, Requirement } from '@/domain/achievements/evaluate';
import { requirementKey } from '@/domain/achievements/evaluate';
import { METRICS, type SnapshotSection } from '@/domain/achievements/metrics';
import {
  emptySnapshot,
  type ActivitySnapshot,
  type GoalFact,
  type MetricContext,
  type MilestoneFact,
  type SkillFact,
  type TaskFact,
} from '@/domain/achievements/snapshot';
import { getLevelInfo } from '@/domain/gamification/levels';
import { computeStreak } from '@/domain/gamification/streak';
import { computeHabitStreak } from '@/domain/habits/streak';
import type { Settings } from '@/domain/settings/schema';
import { getLogicalDate, type LogicalDate } from '@/domain/time';
import { formatInTimeZone } from 'date-fns-tz';
import { levelCurveFromSettings, skillCurveFromSettings } from '../gamification/rules';
import { loadActiveDays } from '../gamification/streakData';
import { loadSkillGraph } from '../skills/load';

type MeasureRepos = Pick<
  TxRepositories,
  'facts' | 'xp' | 'tasks' | 'habits' | 'closures' | 'skills'
>;

export interface MeasureDeps {
  repos: MeasureRepos;
  settings: Settings;
  timeZone: string;
  today: LogicalDate;
}

/** The sections a set of requirements needs. */
export function sectionsNeeded(requirements: readonly Requirement[]): Set<SnapshotSection> {
  const sections = new Set<SnapshotSection>();
  for (const requirement of requirements) {
    switch (requirement.kind) {
      case 'metric':
        sections.add(METRICS[requirement.metric].section);
        break;
      case 'goal_completed':
        sections.add('goals');
        break;
      case 'milestone_completed':
        sections.add('milestones');
        break;
      case 'skill_mastered':
      case 'skill_level':
        sections.add('skills');
        break;
      default:
        break;
    }
  }
  return sections;
}

/** Loads snapshot sections on demand, each at most once. */
export function createSnapshotLoader(deps: MeasureDeps) {
  const { repos, settings, timeZone, today } = deps;
  const dayStart = settings['general.day_start_hour'];
  const loaded = new Set<SnapshotSection>();
  let snapshot: ActivitySnapshot = emptySnapshot();
  let activeDaysCache: Awaited<ReturnType<typeof loadActiveDays>> | null = null;

  const dateOf = (iso: string): LogicalDate => getLogicalDate(new Date(iso), dayStart, timeZone);

  async function activeDays(): Promise<Awaited<ReturnType<typeof loadActiveDays>>> {
    activeDaysCache ??= await loadActiveDays(repos, settings);
    return activeDaysCache;
  }

  // Statements run one after another on purpose (see docs/decisions.md, 2026-11-09).
  const loaders: Record<SnapshotSection, () => Promise<void>> = {
    tasks: async () => {
      const rows = await repos.facts.doneTasks();
      const skillRows = await repos.facts.doneTaskSkills();
      const tagRows = await repos.facts.doneTaskTags();
      const skillsByTask = new Map<string, { skills: string[]; trees: string[] }>();
      for (const row of skillRows) {
        const entry = skillsByTask.get(row.task_id) ?? { skills: [], trees: [] };
        entry.skills.push(row.skill_id);
        if (!entry.trees.includes(row.tree_id)) entry.trees.push(row.tree_id);
        skillsByTask.set(row.task_id, entry);
      }
      const tagsByTask = new Map<string, string[]>();
      for (const row of tagRows) {
        const list = tagsByTask.get(row.task_id) ?? [];
        list.push(row.name.toLocaleLowerCase());
        tagsByTask.set(row.task_id, list);
      }
      const tasks = rows.map((row): TaskFact => {
        const completed = new Date(row.completed_at);
        const date = row.completed_date ?? dateOf(row.completed_at);
        const hour = Number(formatInTimeZone(completed, timeZone, 'H'));
        const { early, late } = timeOfDayFlags(hour, dayStart);
        return {
          date,
          onTime: row.due_date !== null && date <= row.due_date,
          difficulty: row.difficulty,
          early,
          late,
          goalId: row.goal_id,
          areaId: row.area_id,
          skillIds: skillsByTask.get(row.id)?.skills ?? [],
          treeIds: skillsByTask.get(row.id)?.trees ?? [],
          tags: tagsByTask.get(row.id) ?? [],
        };
      });
      snapshot = { ...snapshot, tasks };
    },
    plannedDays: async () => {
      const rows = await repos.facts.plannedDays(today);
      snapshot = {
        ...snapshot,
        plannedDays: rows.map((r) => ({ date: r.date, total: r.total, done: r.done })),
      };
    },
    habitLogs: async () => {
      const rows = await repos.facts.doneHabitLogs();
      snapshot = {
        ...snapshot,
        habitLogs: rows.map((r) => ({ habitId: r.habit_id, date: r.date })),
      };
    },
    goals: async () => {
      const rows = await repos.facts.completedGoals();
      const goals = rows.map((r): GoalFact => ({
        id: r.id,
        date: dateOf(r.completed_at),
        areaId: r.area_id,
        size: r.size,
      }));
      snapshot = { ...snapshot, goals };
    },
    milestones: async () => {
      const rows = await repos.facts.doneMilestones();
      const milestones = rows.map((r): MilestoneFact => ({
        id: r.id,
        goalId: r.goal_id,
        date: dateOf(r.completed_at),
      }));
      snapshot = { ...snapshot, milestones };
    },
    xp: async () => {
      const rows = await repos.facts.profileXpByDate();
      snapshot = { ...snapshot, xp: rows.map((r) => ({ date: r.date, amount: r.total })) };
    },
    activeDays: async () => {
      snapshot = { ...snapshot, activeDays: (await activeDays()).active };
    },
    skills: async () => {
      const graph = await loadSkillGraph(repos, skillCurveFromSettings(settings));
      const skills = graph.skills.map((skill): SkillFact => {
        const status = graph.statuses.get(skill.id);
        return {
          id: skill.id,
          treeId: skill.treeId,
          level: status?.effectiveLevel ?? 0,
          mastered: status?.state === 'mastered',
        };
      });
      snapshot = { ...snapshot, skills };
    },
    focus: async () => {
      const rows = await repos.facts.focusSessions();
      snapshot = {
        ...snapshot,
        focus: rows.map((r) => ({
          date: dateOf(r.started_at),
          minutes: r.actual_minutes ?? 0,
          completed: r.completed === 1,
        })),
      };
    },
    notes: async () => {
      const rows = await repos.facts.notes();
      snapshot = {
        ...snapshot,
        notes: rows.map((r) => ({ date: dateOf(r.created_at), words: r.word_count ?? 0 })),
      };
    },
    reviews: async () => {
      const rows = await repos.facts.reviews();
      snapshot = {
        ...snapshot,
        reviews: rows.map((r) => ({ date: r.period_start, type: r.type })),
      };
    },
    ai: async () => {
      const rows = await repos.facts.appliedProposals();
      snapshot = { ...snapshot, aiProposals: rows.map((r) => ({ date: dateOf(r.applied_at) })) };
    },
  };

  return {
    async ensure(sections: Iterable<SnapshotSection>): Promise<ActivitySnapshot> {
      for (const section of sections) {
        if (loaded.has(section)) continue;
        loaded.add(section);
        await loaders[section]();
      }
      return snapshot;
    },
    activeDays,
  };
}

export type SnapshotLoader = ReturnType<typeof createSnapshotLoader>;

/** Measures every requirement. Missing data measures as 0. */
export async function measureRequirements(
  deps: MeasureDeps,
  requirements: readonly Requirement[],
): Promise<Measurements> {
  const { repos, settings, today } = deps;
  const ctx: MetricContext = { today, weekStart: settings['general.week_start'] };
  const loader = createSnapshotLoader(deps);
  const snapshot = await loader.ensure(sectionsNeeded(requirements));
  const result = new Map<string, Measured>();

  let totalLevel: number | null = null;
  let habitStreaks: { id: string; current: number; best: number }[] | null = null;

  const level = async (): Promise<number> => {
    if (totalLevel !== null) return totalLevel;
    const total = await repos.xp.totalProfileXp();
    const highest = await repos.xp.highestLevelReached();
    totalLevel = getLevelInfo(total, {
      curve: levelCurveFromSettings(settings),
      highestLevelEver: highest,
      allowDelevel: settings['gamification.allow_delevel'],
    }).level;
    return totalLevel;
  };

  const habits = async (): Promise<{ id: string; current: number; best: number }[]> => {
    if (habitStreaks) return habitStreaks;
    const list = await repos.habits.list({ includeArchived: true });
    const logs = await repos.habits.logsByHabit(list.map((habit) => habit.id));
    habitStreaks = list.map((habit) => {
      const streak = computeHabitStreak(habit, logs.get(habit.id) ?? new Map(), {
        today,
        weekStart: ctx.weekStart,
        partialKeepsStreak: settings['habits.partial_keeps_streak'],
      });
      return { id: habit.id, current: streak.current, best: streak.best };
    });
    return habitStreaks;
  };

  const measure = async (requirement: Requirement): Promise<Measured> => {
    switch (requirement.kind) {
      case 'metric':
        return {
          current: calculateMetric(
            requirement.metric,
            requirement.filter,
            requirement.window ?? undefined,
            snapshot,
            ctx,
          ),
        };
      case 'level':
        return { current: await level() };
      case 'streak': {
        const key = requirement.which;
        if (requirement.scope === 'global') {
          const streak = computeStreak((await loader.activeDays()).active, today);
          return { current: key === 'current' ? streak.current : streak.best };
        }
        const all = await habits();
        if (requirement.scope === 'any_habit') {
          return { current: Math.max(0, ...all.map((h) => h[key])) };
        }
        const { habitId } = requirement.scope;
        return { current: all.find((h) => h.id === habitId)?.[key] ?? 0 };
      }
      case 'skill_level':
        return {
          current: snapshot.skills.find((s) => s.id === requirement.skillId)?.level ?? 0,
        };
      case 'skill_mastered': {
        if (requirement.skillId !== null) {
          const skill = snapshot.skills.find((s) => s.id === requirement.skillId);
          return { current: skill?.mastered ? 1 : 0, target: 1 };
        }
        const inTree = snapshot.skills.filter((s) => s.treeId === requirement.treeId);
        const mastered = inTree.filter((s) => s.mastered).length;
        return requirement.all
          ? { current: mastered, target: inTree.length }
          : { current: mastered };
      }
      case 'goal_completed': {
        const count = snapshot.goals.filter(
          (g) =>
            (requirement.goalId === null || g.id === requirement.goalId) &&
            (requirement.areaId === null || g.areaId === requirement.areaId) &&
            (requirement.size === null || g.size === requirement.size),
        ).length;
        return { current: count, target: 1 };
      }
      case 'milestone_completed':
        return {
          current: snapshot.milestones.some((m) => m.id === requirement.milestoneId) ? 1 : 0,
          target: 1,
        };
    }
  };

  for (const requirement of requirements) {
    result.set(requirementKey(requirement), await measure(requirement));
  }
  return result;
}
