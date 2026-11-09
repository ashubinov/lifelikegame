/**
 * Realistic demo data for performance and visual checks (docs/testing.md "Test utilities",
 * docs/features/stats-and-dashboard.md). Writes directly into a database that already has the
 * migrations applied: a few goals with milestones, two skill trees, six habits, and for every day
 * of the period tasks, XP events, habit logs, focus sessions, reviews, day closures and goal
 * progress snapshots. Deterministic for a given seed.
 *
 * It is plain SQL on purpose: going through the services would need a fake clock and take minutes
 * for two years, and the stats queries only read these tables.
 */
import type Database from 'better-sqlite3';
import { fromZonedTime } from 'date-fns-tz';
import { levelFromTotalXp } from '../../src/domain/gamification/levels';
import { addDays, diffDays, isoWeekday, type LogicalDate } from '../../src/domain/time';
import { v7 as uuidv7 } from 'uuid';

export interface DemoOptions {
  /** The last day of the data (the app's "today"). */
  today: LogicalDate;
  /** How many days back the history reaches. */
  days: number;
  seed: number;
  timeZone: string;
  dayStartHour: number;
}

export interface DemoSummary {
  tasks: number;
  doneTasks: number;
  xpEvents: number;
  habitLogs: number;
  focusSessions: number;
  reviews: number;
  levelUps: number;
  totalXp: number;
}

/**
 * A UUID v7 for an instant. Unlike `newId`, a global counter keeps ids unique even when the same
 * millisecond comes back later (rows are written day by day, not in time order).
 */
let sequence = 0;
function newId(when: Date): string {
  sequence = (sequence + 1) % 0x7fffffff;
  return uuidv7({ msecs: when.getTime(), seq: sequence });
}

/** Small, fast, deterministic PRNG (mulberry32). */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Difficulty = 'trivial' | 'easy' | 'medium' | 'hard' | 'epic';
const BASE_XP: Record<Difficulty, number> = {
  trivial: 5,
  easy: 10,
  medium: 20,
  hard: 40,
  epic: 80,
};
const ESTIMATE: Record<Difficulty, number> = {
  trivial: 10,
  easy: 25,
  medium: 45,
  hard: 90,
  epic: 180,
};

const TASK_TITLES = [
  'Разобрать входящие',
  'Прочитать главу',
  'Тренировка',
  'Написать план недели',
  'Ревью кода',
  'Позвонить родителям',
  'Решить 3 задачи',
  'Подготовить отчёт',
  'Уборка',
  'Выучить 20 слов',
  'Оплатить счета',
  'Заметки по книге',
  'Прогулка 5 км',
  'Рефакторинг модуля',
  'Написать тесты',
  'Запись в блог',
  'Планирование бюджета',
  'Приготовить обед на неделю',
];

const GOALS = [
  {
    title: 'Стать backend-разработчиком',
    area: 1,
    size: 'epic',
    color: '#7c8cff',
    months: 18,
    startAgo: 70,
    state: 'active',
  },
  {
    title: 'Английский B2',
    area: 2,
    size: 'large',
    color: '#4fb8a5',
    months: 14,
    startAgo: 125,
    state: 'active',
  },
  {
    title: 'Пробежать полумарафон',
    area: 0,
    size: 'large',
    color: '#e0a458',
    months: 10,
    startAgo: 180,
    state: 'active',
  },
  {
    title: 'Накопить подушку безопасности',
    area: 3,
    size: 'medium',
    color: '#8fbf6a',
    months: 12,
    startAgo: 235,
    state: 'active',
  },
  {
    title: 'Прочитать 24 книги',
    area: 5,
    size: 'medium',
    color: '#c084fc',
    months: 24,
    startAgo: 290,
    state: 'active',
  },
  {
    title: 'Сдать сертификат AWS',
    area: 1,
    size: 'medium',
    color: '#5aa9d6',
    months: 9,
    startAgo: 520,
    state: 'completed',
  },
  {
    title: 'Освоить гитару',
    area: 5,
    size: 'small',
    color: '#d98080',
    months: 14,
    startAgo: 330,
    state: 'paused',
  },
] as const;

const TREES = [
  {
    name: 'Программирование',
    color: '#7c8cff',
    skills: ['TypeScript', 'Rust', 'Алгоритмы', 'Базы данных', 'Архитектура', 'Тестирование'],
  },
  {
    name: 'Английский',
    color: '#4fb8a5',
    skills: ['Грамматика', 'Лексика', 'Аудирование', 'Разговор', 'Письмо'],
  },
] as const;

const HABITS = [
  { title: 'Зарядка', schedule: { type: 'daily' }, discipline: 0.85, color: '#e0a458' },
  { title: 'Чтение 20 минут', schedule: { type: 'daily' }, discipline: 0.72, color: '#c084fc' },
  { title: 'Английский (Anki)', schedule: { type: 'daily' }, discipline: 0.78, color: '#4fb8a5' },
  {
    title: 'Тренировка',
    schedule: { type: 'weekdays', days: [1, 3, 5] },
    discipline: 0.8,
    color: '#d98080',
  },
  { title: 'Медитация', schedule: { type: 'daily' }, discipline: 0.5, color: '#5aa9d6' },
  {
    title: 'Прогулка',
    schedule: { type: 'weekdays', days: [6, 7] },
    discipline: 0.7,
    color: '#8fbf6a',
  },
] as const;

export function generateDemoData(db: Database.Database, options: DemoOptions): DemoSummary {
  const { today, days, timeZone, dayStartHour } = options;
  const random = createRandom(options.seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const chance = (p: number): boolean => random() < p;
  const normal = (): number => (random() + random() + random() - 1.5) / 1.5;

  const first = addDays(today, -(days - 1));
  const at = (date: LogicalDate, hour: number, minute = 0): Date =>
    fromZonedTime(
      `${date}T${String(Math.floor(hour)).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`,
      timeZone,
    );
  /** The instant for a wall-clock hour of a logical day (hours before the day start belong to the next real date). */
  const instant = (date: LogicalDate, hour: number, minute = 0): Date =>
    hour < dayStartHour ? at(addDays(date, 1), hour, minute) : at(date, hour, minute);
  const iso = (date: Date): string => date.toISOString();

  const summary: DemoSummary = {
    tasks: 0,
    doneTasks: 0,
    xpEvents: 0,
    habitLogs: 0,
    focusSessions: 0,
    reviews: 0,
    levelUps: 0,
    totalXp: 0,
  };

  const run = db.transaction(() => {
    const created = iso(at(first, 9));
    db.prepare(
      `UPDATE profile SET display_name = 'Демо', onboarding_completed = 1, created_at = ?, updated_at = ? WHERE id = 'me'`,
    ).run(created, created);

    const areaIds = db
      .prepare('SELECT id FROM areas ORDER BY sort_order')
      .all()
      .map((row) => (row as { id: string }).id);

    // ---- Goals and milestones ------------------------------------------------------------------
    const insertGoal = db.prepare(
      `INSERT INTO goals (id, area_id, title, status, priority, size, progress_mode, start_date, target_date,
                          completed_at, color, sort_order, created_at, updated_at, why)
       VALUES (?, ?, ?, ?, ?, ?, 'tasks', ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertMilestone = db.prepare(
      `INSERT INTO milestones (id, goal_id, title, sort_order, status, due_date, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const goals = GOALS.map((spec, index) => {
      const start = addDays(today, -Math.min(days - 2, spec.startAgo));
      const target = addDays(start, Math.round(spec.months * 30.4));
      const id = newId(at(start, 10, index));
      const completedDate =
        spec.state === 'completed' ? addDays(start, Math.round(spec.months * 27)) : null;
      const completedAt =
        completedDate && completedDate <= today ? iso(instant(completedDate, 18)) : null;
      insertGoal.run(
        id,
        areaIds[spec.area] ?? null,
        spec.title,
        completedAt ? 'completed' : spec.state === 'completed' ? 'active' : spec.state,
        index === 0 ? 3 : index < 3 ? 2 : 1,
        spec.size,
        start,
        target,
        completedAt,
        spec.color,
        index + 1,
        iso(at(start, 10)),
        iso(at(start, 10)),
        'Потому что это важно',
      );
      const total = 3 + (index % 3);
      const milestones = Array.from({ length: total }, (_, m) => {
        // One milestone is due soon, so the dashboard's "upcoming" has something to show.
        const due =
          index === 1 && m === 0
            ? addDays(today, 9)
            : addDays(start, Math.round(((m + 1) / total) * spec.months * 30.4));
        const done = completedAt !== null || due < addDays(today, -20 - m * 10);
        const mid = newId(at(start, 11, m));
        insertMilestone.run(
          mid,
          id,
          `Этап ${String(m + 1)}`,
          m + 1,
          done ? 'done' : 'open',
          due,
          done ? iso(instant(due > today ? today : due, 17)) : null,
          iso(at(start, 11)),
          iso(at(start, 11)),
        );
        return { id: mid, due, done };
      });
      return {
        id,
        spec,
        start,
        target,
        completedDate: completedAt ? completedDate : null,
        milestones,
      };
    });

    // ---- Skills ----------------------------------------------------------------------------------
    const insertTree = db.prepare(
      `INSERT INTO skill_trees (id, name, color, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertSkill = db.prepare(
      `INSERT INTO skills (id, tree_id, name, color, max_level, tier, created_at, updated_at)
       VALUES (?, ?, ?, ?, 10, ?, ?, ?)`,
    );
    const insertEdge = db.prepare(
      `INSERT INTO skill_edges (id, from_skill_id, to_skill_id, required_level) VALUES (?, ?, ?, ?)`,
    );
    const trees = TREES.map((tree, ti) => {
      const treeId = newId(at(first, 12, ti));
      insertTree.run(treeId, tree.name, tree.color, ti + 1, created, created);
      const ids = tree.skills.map((name, si) => {
        const id = newId(at(first, 12, ti * 10 + si + 1));
        insertSkill.run(
          id,
          treeId,
          name,
          tree.color,
          si < 2 ? 0 : si < 4 ? 1 : 2,
          created,
          created,
        );
        return id;
      });
      // A simple fan-in: every skill from the third on needs one of the first two at level 2.
      ids.forEach((id, si) => {
        if (si >= 2) {
          insertEdge.run(newId(at(first, 13, ti * 10 + si)), ids[si % 2] ?? id, id, 2);
        }
      });
      return { treeId, skills: ids };
    });
    // The first two goals train the two trees; the others have no skills.
    const skillsOf = (goalIndex: number): string[] => trees[goalIndex]?.skills ?? [];

    // ---- Habits ----------------------------------------------------------------------------------
    const insertHabit = db.prepare(
      `INSERT INTO habits (id, title, kind, target_value, schedule, difficulty, color, sort_order, active,
                           start_date, created_at, updated_at)
       VALUES (?, ?, 'boolean', 1, ?, 'easy', ?, ?, 1, ?, ?, ?)`,
    );
    const habits = HABITS.map((spec, index) => {
      const start = addDays(first, index * 20);
      const id = newId(at(start, 8, index));
      insertHabit.run(
        id,
        spec.title,
        JSON.stringify(spec.schedule),
        spec.color,
        index + 1,
        start,
        iso(at(start, 8)),
        iso(at(start, 8)),
      );
      return { id, spec, start, run: 0 };
    });

    // ---- Statements --------------------------------------------------------------------------------
    const insertTask = db.prepare(
      `INSERT INTO tasks (id, goal_id, milestone_id, title, status, priority, difficulty, estimate_minutes,
                          scheduled_date, due_date, completed_at, completed_date, rollover_count,
                          sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertTaskSkill = db.prepare(
      'INSERT INTO task_skills (task_id, skill_id, weight) VALUES (?, ?, ?)',
    );
    const insertXp = db.prepare(
      `INSERT INTO xp_events (id, amount, reason, source_type, source_id, skill_id, counts_for_profile,
                              logical_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertLog = db.prepare(
      `INSERT INTO habit_logs (id, habit_id, date, value, status, created_at) VALUES (?, ?, ?, 1, 'done', ?)`,
    );
    const insertFocus = db.prepare(
      `INSERT INTO focus_sessions (id, task_id, planned_minutes, started_at, ended_at, actual_minutes, completed)
       VALUES (?, ?, 25, ?, ?, ?, ?)`,
    );
    const insertReview = db.prepare(
      `INSERT INTO reviews (id, type, period_start, period_end, mood, energy, created_at, updated_at)
       VALUES (?, 'daily', ?, ?, ?, ?, ?, ?)`,
    );
    const insertClosure = db.prepare(
      'INSERT INTO day_closures (date, closed_at, summary) VALUES (?, ?, ?)',
    );
    const insertActivity = db.prepare(
      'INSERT INTO activity_log (id, type, payload, logical_date, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const insertLevel = db.prepare(
      'INSERT INTO level_history (id, level, reached_at, total_xp_at) VALUES (?, ?, ?, ?)',
    );

    let totalXp = 0;
    let level = 1;
    const earn = (
      amount: number,
      reason: string,
      sourceType: string,
      sourceId: string,
      date: LogicalDate,
      when: Date,
    ): void => {
      insertXp.run(newId(when), amount, reason, sourceType, sourceId, null, 1, date, iso(when));
      summary.xpEvents += 1;
      totalXp += amount;
      const reached = levelFromTotalXp(totalXp);
      while (level < reached) {
        level += 1;
        insertLevel.run(newId(when), level, iso(when), totalXp);
        summary.levelUps += 1;
      }
    };

    // A dip in the middle of the period makes the charts less perfect.
    const slumpStart = Math.floor(days * 0.55);

    for (let offset = 0; offset < days; offset += 1) {
      const date = addDays(first, offset);
      const isToday = date === today;
      const weekday = isoWeekday(date);
      const weekend = weekday >= 6;
      const trend = 0.55 + 0.35 * (offset / Math.max(1, days));
      const slump = offset >= slumpStart && offset < slumpStart + 14 ? 0.25 : 1;
      const off = chance(0.05);
      const energy = Math.max(
        0,
        (weekend ? 0.7 : 1) * trend * slump * (off ? 0.1 : 1) + 0.12 * normal(),
      );

      let doneToday = 0;
      let rolled = 0;
      let xpToday = 0;
      const planned = Math.max(
        0,
        Math.round((weekend ? 2 : 4) + 2 * normal() + (energy > 0.8 ? 1 : 0)),
      );

      for (let n = 0; n < planned; n += 1) {
        const roll = random();
        const difficulty: Difficulty =
          roll < 0.1
            ? 'trivial'
            : roll < 0.5
              ? 'easy'
              : roll < 0.82
                ? 'medium'
                : roll < 0.96
                  ? 'hard'
                  : 'epic';
        const goalIndex = chance(0.6) ? Math.floor(random() * goals.length) : -1;
        const goal = goalIndex >= 0 ? goals[goalIndex] : undefined;
        const goalActive =
          goal !== undefined && goal.start <= date && (goal.completedDate ?? '9999') >= date;
        const milestone = goalActive ? pick(goal.milestones) : undefined;
        const skillPool = goalActive ? skillsOf(goalIndex) : [];
        const taskId = newId(at(date, 8 + (n % 6), n));
        const createdAt = iso(at(date, 8, n));
        const title = pick(TASK_TITLES);
        const finish = chance(Math.min(0.97, energy * 0.9 + 0.1));

        const write = (
          status: 'done' | 'todo' | 'cancelled',
          scheduled: LogicalDate,
          completed: { at: Date; date: LogicalDate } | null,
          rollovers: number,
        ): void => {
          insertTask.run(
            taskId,
            goalActive ? goal.id : null,
            milestone?.id ?? null,
            title,
            status,
            chance(0.2) ? 2 : 1,
            difficulty,
            ESTIMATE[difficulty],
            scheduled,
            chance(0.1) ? addDays(scheduled, 2) : null,
            completed ? iso(completed.at) : null,
            completed?.date ?? null,
            rollovers,
            n + 1,
            createdAt,
            createdAt,
          );
          summary.tasks += 1;
          if (skillPool.length > 0 && chance(0.7)) {
            const chosen = [...new Set([pick(skillPool), pick(skillPool)])];
            chosen.forEach((skill) => insertTaskSkill.run(taskId, skill, 1));
            if (completed) {
              const share = Math.round(BASE_XP[difficulty] / chosen.length);
              chosen.forEach((skill) => {
                insertXp.run(
                  newId(completed.at),
                  share,
                  'task',
                  'task',
                  taskId,
                  skill,
                  0,
                  completed.date,
                  iso(completed.at),
                );
                summary.xpEvents += 1;
              });
            }
          }
        };

        if (isToday) {
          // Today: part of the plan is already done, the rest is still open.
          if (finish && chance(0.55)) {
            const when = instant(date, 9 + Math.floor(random() * 4), Math.floor(random() * 60));
            write('done', date, { at: when, date }, 0);
            const amount = BASE_XP[difficulty];
            earn(amount, 'task', 'task', taskId, date, when);
            xpToday += amount;
            doneToday += 1;
            summary.doneTasks += 1;
          } else {
            write('todo', date, null, 0);
          }
        } else if (finish) {
          const hourRoll = random();
          const hour =
            hourRoll < 0.07
              ? Math.floor(random() * dayStartHour)
              : hourRoll < 0.55
                ? Math.min(23, Math.max(dayStartHour, Math.round(10.5 + 2 * normal() * 1.5)))
                : Math.min(23, Math.max(dayStartHour, Math.round(20 + 2.5 * normal())));
          const when = instant(date, hour, Math.floor(random() * 60));
          write('done', date, { at: when, date }, 0);
          const amount = Math.round(BASE_XP[difficulty] * (1 + Math.min(0.15, offset * 0.0005)));
          earn(amount, 'task', 'task', taskId, date, when);
          xpToday += amount;
          doneToday += 1;
          summary.doneTasks += 1;
          if (chance(0.3)) {
            const minutes = Math.max(10, Math.round(ESTIMATE[difficulty] * (0.8 + 0.4 * random())));
            insertFocus.run(
              newId(when),
              taskId,
              iso(when),
              iso(new Date(when.getTime() + minutes * 60_000)),
              minutes,
              1,
            );
            summary.focusSessions += 1;
          }
        } else if (chance(0.5) && addDays(date, 1) < today) {
          // Carried to the next day and finished there.
          const next = addDays(date, 1);
          const when = instant(next, 10 + Math.floor(random() * 8), Math.floor(random() * 60));
          write('done', next, { at: when, date: next }, 1);
          earn(BASE_XP[difficulty], 'task', 'task', taskId, next, when);
          summary.doneTasks += 1;
          rolled += 1;
        } else if (chance(0.5)) {
          write('cancelled', date, null, 0);
        } else if (diffDays(date, today) <= 4) {
          // The last few days: still open, carried to today by the day rollover.
          write('todo', today, null, diffDays(date, today));
          rolled += 1;
        } else {
          write('cancelled', date, null, 0);
        }
      }

      // Habits.
      let habitsDone = 0;
      for (const habit of habits) {
        if (date < habit.start) continue;
        const schedule: { type: string; days?: readonly number[] } = habit.spec.schedule;
        const scheduled = schedule.type === 'daily' || (schedule.days?.includes(weekday) ?? false);
        if (!scheduled) continue;
        const done = chance(Math.min(0.96, habit.spec.discipline * (0.6 + 0.5 * energy)));
        if (!done) {
          habit.run = 0;
          continue;
        }
        const when = instant(date, 7 + Math.floor(random() * 14), Math.floor(random() * 60));
        const logId = newId(when);
        insertLog.run(logId, habit.id, date, iso(when));
        summary.habitLogs += 1;
        habitsDone += 1;
        habit.run += 1;
        earn(8, 'habit', 'habit_log', logId, date, when);
        xpToday += 8;
        if ([7, 30, 100, 365].includes(habit.run)) {
          const bonus = habit.run === 7 ? 30 : habit.run === 30 ? 100 : 300;
          earn(bonus, 'streak_bonus', 'habit_log', logId, date, when);
          xpToday += bonus;
        }
      }

      // Goal and milestone completions land on their dates.
      for (const goal of goals) {
        if (goal.completedDate === date) {
          const when = instant(date, 18);
          earn(
            { small: 100, medium: 250, large: 500, epic: 1000 }[goal.spec.size],
            'goal',
            'goal',
            goal.id,
            date,
            when,
          );
        }
        for (const milestone of goal.milestones) {
          if (milestone.done && milestone.due === date)
            earn(50, 'milestone', 'milestone', milestone.id, date, instant(date, 17));
        }
      }

      // Focus sessions without a task, reviews.
      if (doneToday + habitsDone > 0) {
        if (chance(0.35)) {
          const when = instant(date, 9 + Math.floor(random() * 10));
          const minutes = chance(0.85) ? 25 : 12 + Math.floor(random() * 10);
          insertFocus.run(
            newId(when),
            null,
            iso(when),
            iso(new Date(when.getTime() + minutes * 60_000)),
            minutes,
            minutes === 25 ? 1 : 0,
          );
          summary.focusSessions += 1;
          if (minutes === 25) earn(5, 'focus', 'focus', newId(when), date, when);
        }
        if (!isToday && chance(0.6)) {
          const when = instant(date, 21, 30);
          const mood = Math.max(
            1,
            Math.min(5, Math.round(2.6 + 0.3 * (doneToday - 3) + 0.8 * normal())),
          );
          const feel = Math.max(
            1,
            Math.min(5, Math.round(2.8 + 0.5 * (energy - 0.6) * 4 + 0.7 * normal())),
          );
          insertReview.run(newId(when), date, date, mood, feel, iso(when), iso(when));
          summary.reviews += 1;
          earn(10, 'review', 'review', date, date, when);
          xpToday += 10;
        }
      }

      if (!isToday) {
        insertClosure.run(
          date,
          iso(instant(addDays(date, 1), dayStartHour, 1)),
          JSON.stringify({
            tasksDone: doneToday,
            xpEarned: xpToday,
            rolledOver: rolled,
            penaltyXp: 0,
            habitsDone,
            habitsFrozen: 0,
            streakFrozen: false,
            freezesEarned: 0,
          }),
        );
        // Daily progress snapshot of every goal that is under way: a slow S-curve plus noise.
        const snapshot: Record<string, number> = {};
        for (const goal of goals) {
          if (goal.start > date || (goal.completedDate !== null && goal.completedDate < date))
            continue;
          const span = Math.max(1, diffDays(goal.start, goal.completedDate ?? goal.target));
          const t = Math.min(1, diffDays(goal.start, date) / span);
          const curve = t * t * (3 - 2 * t);
          snapshot[goal.id] = Math.max(
            0,
            Math.min(1, Math.round((curve * 0.9 + 0.01 * normal()) * 1000) / 1000),
          );
        }
        if (Object.keys(snapshot).length > 0) {
          insertActivity.run(
            newId(instant(addDays(date, 1), dayStartHour, 2)),
            'goal.progress_snapshot',
            JSON.stringify({ goals: snapshot }),
            date,
            iso(instant(addDays(date, 1), dayStartHour, 2)),
          );
        }
      }
    }
    // Things coming up: tasks with a deadline in the next two weeks.
    [
      'Оплатить налог',
      'Подготовить презентацию',
      'Записаться к врачу',
      'Сдать отчёт',
      'Продлить страховку',
    ].forEach((title, k) => {
      const when = at(today, 9, 30 + k);
      insertTask.run(
        newId(when),
        null,
        null,
        title,
        'todo',
        1,
        'easy',
        25,
        addDays(today, 1 + k * 2),
        addDays(today, 2 + k * 3),
        null,
        null,
        0,
        100 + k,
        iso(when),
        iso(when),
      );
      summary.tasks += 1;
    });
    summary.totalXp = totalXp;
  });
  run();
  return summary;
}
