/**
 * Entity mirror notes (docs/obsidian.md "Entity mirror note format" and "Two-way sync rules").
 *
 * App → files: domain events mark the mirrors dirty; one debounced pass builds every goal, skill
 * and skill-tree note, skips the ones whose content did not change, and writes the rest
 * atomically. File → app: when a mirror is edited outside, its `status`, `target_date` and (for
 * manual goals) `progress`, and the milestone checkboxes, are applied to the entity. A mirror
 * that was deleted outside is recreated; one that was renamed or moved is found again by
 * `llg_id`.
 */
import type { Repositories } from '@/db/instance';
import type { NoteRecord } from '@/db/repositories/notesRepo';
import { splitFrontmatter } from '@/domain/notes/frontmatter';
import { wikilinkFor, type ResolverNote } from '@/domain/notes/links';
import {
  buildGoalMirror,
  buildSkillMirror,
  buildTreeMirror,
  composeMirror,
  MIRROR_BEGIN,
  MIRROR_END,
  readMilestoneChecks,
  readMirrorMeta,
  type BuiltMirror,
  type MirrorLabels,
} from '@/domain/notes/mirror';
import { dirname, joinPath, sanitizeFileName, stripMd, uniquePath } from '@/domain/notes/paths';
import { GOAL_STATUSES, type Goal } from '@/domain/goals/types';
import { isLogicalDate, addDays, getLogicalDate, type Clock } from '@/domain/time';
import type { Settings } from '@/domain/settings/schema';
import { loadGoalsSnapshot } from '@/features/goals/load';
import type { GoalService, SettableGoalStatus } from '@/features/goals/service';
import { loadSkillsSnapshot } from '@/features/skills/load';
import type { DomainEvent, DomainEventMap, EventBus } from '@/services/bus';
import type { VaultFs } from '@/services/vault/vaultFs';
import { vaultFolders } from './folders';
import type { NotesService } from './service';
import type { VaultIndex } from './vaultIndex';

export interface MirrorDeps {
  repos: Repositories;
  clock: Clock;
  getSettings: () => Settings;
  timeZone: string;
  bus: EventBus<DomainEventMap>;
  fs: VaultFs;
  index: VaultIndex;
  notes: NotesService;
  goals: Pick<
    GoalService,
    | 'updateGoal'
    | 'completeGoal'
    | 'reopenGoal'
    | 'setStatus'
    | 'completeMilestone'
    | 'reopenMilestone'
  >;
  labels: () => MirrorLabels;
  debounceMs?: number;
  onError?: (error: unknown) => void;
}

type EntityType = 'goal' | 'skill' | 'skill_tree';

/**
 * What the app last wrote into the fields a user may edit outside. A later difference between the
 * file and this base is the user's edit, even when the app changed the entity in the meantime.
 */
interface MirrorBase {
  status: unknown;
  targetDate: unknown;
  progress: unknown;
  checks: Map<string, boolean>;
}

/** Events after which mirrors may be out of date. */
const DIRTY_EVENTS: ReadonlySet<DomainEvent['type']> = new Set([
  'goal.created',
  'goal.updated',
  'goal.completed',
  'goal.reopened',
  'goal.deleted',
  'goal.restored',
  'goal.metric_logged',
  'milestone.created',
  'milestone.updated',
  'milestone.completed',
  'milestone.reopened',
  'milestone.deleted',
  'milestone.restored',
  'milestones.reordered',
  'areas.changed',
  'task.created',
  'task.updated',
  'task.completed',
  'task.uncompleted',
  'task.deleted',
  'task.restored',
  'skills.changed',
  'skill.links_changed',
  'skill.xp_gained',
  'skill.level_up',
  'skill.mastered',
  'skill.unlocked',
]);

const RECENT_DAYS = 30;
const RECENT_LIMIT = 5;
const OPEN_TASKS_LIMIT = 10;

export function createMirrorService(deps: MirrorDeps) {
  const { repos, clock, bus, index, notes, fs } = deps;
  const debounceMs = deps.debounceMs ?? 1000;

  /** What was last written per entity: skip identical builds without touching the disk. */
  const signatures = new Map<string, { path: string; signature: string; base: MirrorBase }>();
  /** Mirrors edited outside: check the file again on the next pass even if the build is unchanged. */
  const forced = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  let started = false;
  const unsubscribers: (() => void)[] = [];

  const key = (type: EntityType, id: string): string => `${type}:${id}`;
  const settings = (): Settings => deps.getSettings();
  const report = (error: unknown): void => {
    (
      deps.onError ??
      ((e: unknown) => {
        console.error('[mirror]', e);
      })
    )(error);
  };

  function mirrorRecords(): Map<string, NoteRecord> {
    const map = new Map<string, NoteRecord>();
    for (const record of index.allRecords()) {
      if (record.kind !== 'entity_mirror' || !record.entityType || !record.entityId) continue;
      const k = key(record.entityType as EntityType, record.entityId);
      const previous = map.get(k);
      if (!previous || record.updatedAt > previous.updatedAt) map.set(k, record);
    }
    return map;
  }

  /** The entity's mirror path: its record (even if moved), else the stored path, else `null`. */
  function currentPath(
    type: EntityType,
    id: string,
    stored: string | null,
    records: Map<string, NoteRecord>,
  ): string | null {
    const record = records.get(key(type, id));
    if (stored && index.recordByPath(stored)?.entityId === id) return stored;
    return record?.path ?? null;
  }

  // ---- App → files ---------------------------------------------------------------------------------

  interface Planned {
    type: EntityType;
    id: string;
    path: string;
    built: BuiltMirror;
    title: string;
    /** The entity had a note once, but the file is gone: it is being recreated. */
    recreated: boolean;
    /** Called once the file exists, to remember its path on the entity. */
    remember?: (path: string) => Promise<void>;
  }

  async function regenerate(): Promise<void> {
    if (!index.info()) return;
    const cfg = settings();
    const wantGoals = cfg['vault.mirror_goals'];
    const wantSkills = cfg['vault.mirror_skills'];
    if (!wantGoals && !wantSkills) return;

    const folders = vaultFolders(cfg, index.appPrefix());
    const records = mirrorRecords();
    const today = getLogicalDate(clock.now(), cfg['general.day_start_hour'], deps.timeZone);
    const labels = deps.labels();

    // Paths first: links between mirrors need to know where every other mirror lives.
    const known: ResolverNote[] = index.allRecords().map((r) => ({
      id: r.id,
      path: r.path,
      title: r.title,
      aliases: [],
    }));
    const taken = new Set(known.map((n) => n.path.toLowerCase()));
    const claim = (path: string): string => {
      const free = uniquePath(path, (p) => taken.has(p.toLowerCase()));
      taken.add(free.toLowerCase());
      return free;
    };
    const planned: ResolverNote[] = [...known];
    const link = (path: string, alias?: string): string => wikilinkFor({ path }, planned, alias);

    const goalsSnap =
      wantGoals || wantSkills
        ? await loadGoalsSnapshot(repos, { settings: cfg, today, timeZone: deps.timeZone })
        : null;
    const skillsSnap =
      wantSkills || wantGoals ? await loadSkillsSnapshot(repos, cfg['xp.skill_curve']) : null;

    const plans: Planned[] = [];
    /** Entities whose stored note path no longer leads to a note (deleted outside). */
    const lost = new Set<string>();

    // ---- Skills and trees ----
    const skillPath = new Map<string, string>();
    const treePath = new Map<string, string>();
    if (skillsSnap) {
      for (const view of skillsSnap.trees) {
        const treeKey = key('skill_tree', view.tree.id);
        const folder = joinPath(folders.skills, sanitizeFileName(view.tree.name));
        const existingTree = records.get(treeKey);
        const treeFile =
          existingTree?.path ?? claim(joinPath(folder, `_${sanitizeFileName(view.tree.name)}.md`));
        treePath.set(view.tree.id, treeFile);
        if (!existingTree)
          planned.push({
            id: `plan:${treeKey}`,
            path: treeFile,
            title: `_${view.tree.name}`,
            aliases: [],
          });
        for (const skill of view.skills) {
          const existing = currentPath('skill', skill.id, skill.notePath, records);
          const path =
            existing ?? claim(joinPath(dirname(treeFile), `${sanitizeFileName(skill.name)}.md`));
          skillPath.set(skill.id, path);
          if (!existing)
            planned.push({ id: `plan:skill:${skill.id}`, path, title: skill.name, aliases: [] });
          if (!existing && skill.notePath) lost.add(key('skill', skill.id));
        }
      }
    }
    const goalPath = new Map<string, string>();
    if (goalsSnap) {
      for (const goal of goalsSnap.goals) {
        const existing = currentPath('goal', goal.id, goal.notePath, records);
        const path =
          existing ?? claim(joinPath(folders.goals, `${sanitizeFileName(goal.title)}.md`));
        goalPath.set(goal.id, path);
        if (!existing)
          planned.push({ id: `plan:goal:${goal.id}`, path, title: goal.title, aliases: [] });
        if (!existing && goal.notePath) lost.add(key('goal', goal.id));
      }
    }

    if (wantSkills && skillsSnap) {
      const since = addDays(today, -RECENT_DAYS);
      for (const view of skillsSnap.trees) {
        const treeFile = treePath.get(view.tree.id);
        if (!treeFile) continue;
        const tiers = new Map<number, { link: string; level: number; maxLevel: number }[]>();
        for (const skill of view.skills) {
          const status = skillsSnap.statuses.get(skill.id);
          const path = skillPath.get(skill.id);
          if (!path) continue;
          const list = tiers.get(skill.tier) ?? [];
          list.push({
            link: link(path),
            level: status?.effectiveLevel ?? 0,
            maxLevel: skill.maxLevel,
          });
          tiers.set(skill.tier, list);
        }
        const linkedGoal = view.tree.goalId ? goalPath.get(view.tree.goalId) : undefined;
        plans.push({
          type: 'skill_tree',
          id: view.tree.id,
          path: treeFile,
          title: view.tree.name,
          recreated: false,
          built: buildTreeMirror(
            {
              id: view.tree.id,
              name: view.tree.name,
              description: view.tree.description,
              goalLink: linkedGoal && wantGoals ? link(linkedGoal) : null,
              tiers: [...tiers.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(([tier, skills]) => ({ tier, skills })),
            },
            labels,
          ),
        });
        for (const skill of view.skills) {
          const path = skillPath.get(skill.id);
          const status = skillsSnap.statuses.get(skill.id);
          if (!path || !status) continue;
          const history = (await repos.skills.xpHistory(skill.id, since))
            .slice(-RECENT_LIMIT)
            .reverse();
          const prerequisites = view.edges
            .filter((edge) => edge.toSkillId === skill.id)
            .flatMap((edge) => {
              const from = skillPath.get(edge.fromSkillId);
              return from ? [{ link: link(from), requiredLevel: edge.requiredLevel }] : [];
            });
          plans.push({
            type: 'skill',
            id: skill.id,
            path,
            title: skill.name,
            recreated: lost.has(key('skill', skill.id)),
            built: buildSkillMirror(
              {
                id: skill.id,
                name: skill.name,
                description: skill.description,
                masteryCriteria: skill.masteryCriteria,
                treeName: view.tree.name,
                treeLink: link(treeFile),
                level: status.effectiveLevel,
                maxLevel: skill.maxLevel,
                state: status.state,
                xp: status.xp,
                prerequisites,
                resources: skill.resources.map((r) => ({
                  title: r.title,
                  url: r.url,
                  done: r.done,
                })),
                recent: history.map((h) => ({ date: h.date, xp: h.xp })),
              },
              labels,
            ),
            remember: async (finalPath) => {
              if (skill.notePath !== finalPath)
                await repos.skills.updateSkill(skill.id, { notePath: finalPath });
            },
          });
        }
      }
    }

    if (wantGoals && goalsSnap) {
      const openTasks = await repos.tasks.listOpenTopLevel();
      const tasksByGoal = new Map<string, string[]>();
      for (const task of openTasks) {
        if (!task.goalId) continue;
        tasksByGoal.set(task.goalId, [...(tasksByGoal.get(task.goalId) ?? []), task.title]);
      }
      const areaName = new Map(goalsSnap.areas.map((a) => [a.id, a.name]));
      for (const goal of goalsSnap.goals) {
        const path = goalPath.get(goal.id);
        const view = goalsSnap.views.get(goal.id);
        if (!path || !view) continue;
        const skillIds = await repos.skills.goalSkillIds(goal.id);
        const treeLinks = new Set<string>();
        for (const view2 of skillsSnap?.trees ?? []) {
          if (view2.tree.goalId === goal.id) {
            const treeFile = treePath.get(view2.tree.id);
            if (treeFile && wantSkills) treeLinks.add(link(treeFile));
          }
        }
        plans.push({
          type: 'goal',
          id: goal.id,
          path,
          title: goal.title,
          recreated: lost.has(key('goal', goal.id)),
          built: buildGoalMirror(
            {
              id: goal.id,
              title: goal.title,
              status: goal.status,
              why: goal.why,
              description: goal.description,
              targetDate: goal.targetDate,
              areaName: goal.areaId ? (areaName.get(goal.areaId) ?? null) : null,
              progress: view.progress,
              milestones: goalsSnap.milestones
                .filter((m) => m.goalId === goal.id)
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((m) => ({
                  id: m.id,
                  title: m.title,
                  done: m.status === 'done',
                  dueDate: m.dueDate,
                })),
              skillLinks: wantSkills
                ? skillIds.flatMap((id) => {
                    const p = skillPath.get(id);
                    return p ? [link(p)] : [];
                  })
                : [],
              treeLinks: [...treeLinks],
              openTasks: (tasksByGoal.get(goal.id) ?? []).slice(0, OPEN_TASKS_LIMIT),
            },
            labels,
          ),
          remember: async (finalPath) => {
            if (goal.notePath !== finalPath)
              await repos.goals.update(goal.id, { notePath: finalPath });
          },
        });
      }
    }

    for (const plan of plans) {
      try {
        await write(plan);
      } catch (error) {
        report(error);
      }
    }

    await trashDeleted(records, goalsSnap?.goals ?? [], skillsSnap);
  }

  async function write(plan: Planned): Promise<void> {
    const k = key(plan.type, plan.id);
    const signature = JSON.stringify([plan.path, plan.built.frontmatter, plan.built.generated]);
    const record = index.recordByPath(plan.path);
    const last = signatures.get(k);
    if (last?.signature === signature && record && !forced.has(k)) return;
    forced.delete(k);

    let path = plan.path;
    let existing: string | null = null;
    let mtime: number | undefined;
    if (record) {
      const read = await fs.read(path).catch(() => null);
      existing = read?.content ?? null;
      mtime = read?.mtime;
    }

    // A goal / skill renamed in the app renames its note — unless the user renamed the file.
    if (existing !== null && plan.type !== 'skill_tree') {
      const oldTitle = splitFrontmatter(existing).data.title;
      if (
        typeof oldTitle === 'string' &&
        oldTitle !== plan.title &&
        stripMd(path.slice(path.lastIndexOf('/') + 1)) === sanitizeFileName(oldTitle)
      ) {
        const renamed = await notes.renameNote(path, plan.title);
        path = renamed.path;
        const read = await fs.read(path);
        existing = read.content;
        mtime = read.mtime;
      }
    }

    const composed = composeMirror(existing, plan.built, clock.now().toISOString());
    if (composed.changed || existing === null) {
      const written = await fs.write(path, composed.content, mtime);
      await index.indexWritten(path, composed.content, written.mtime, 'app');
    }
    await plan.remember?.(path);
    signatures.set(k, {
      path,
      signature: JSON.stringify([path, plan.built.frontmatter, plan.built.generated]),
      base: {
        status: plan.built.frontmatter.status,
        targetDate: plan.built.frontmatter.target_date,
        progress: plan.built.frontmatter.progress,
        checks: readMilestoneChecks(`---
---
${MIRROR_BEGIN}
${plan.built.generated}
${MIRROR_END}`),
      },
    });
    if (plan.recreated && existing === null) {
      bus.emit({ type: 'mirror.recreated', entityType: plan.type, entityId: plan.id });
    }
  }

  async function trashDeleted(
    records: Map<string, NoteRecord>,
    liveGoals: readonly Goal[],
    skillsSnap: Awaited<ReturnType<typeof loadSkillsSnapshot>> | null,
  ): Promise<void> {
    const liveGoalIds = new Set(liveGoals.map((g) => g.id));
    const liveSkillIds = new Set(skillsSnap?.skills.map((s) => s.id) ?? []);
    const liveTreeIds = new Set(skillsSnap?.trees.map((t) => t.tree.id) ?? []);
    for (const [k, record] of records) {
      const [type, id] = k.split(':') as [EntityType, string];
      let gone = false;
      if (type === 'goal' && !liveGoalIds.has(id)) {
        const goal = await repos.goals.get(id);
        gone = goal !== undefined && goal.deletedAt !== null;
        if (goal && gone && goal.notePath) await repos.goals.update(id, { notePath: null });
      } else if (type === 'skill' && !liveSkillIds.has(id)) {
        const skill = await repos.skills.getSkill(id);
        gone = skill !== undefined && skill.deletedAt !== null;
        if (skill && gone && skill.notePath) await repos.skills.updateSkill(id, { notePath: null });
      } else if (type === 'skill_tree' && !liveTreeIds.has(id)) {
        const tree = await repos.skills.getTree(id);
        gone = tree !== undefined && tree.deletedAt !== null;
      }
      if (gone && notes.isWritable(record.path)) {
        await notes.deleteNote(record.path).catch(report);
        signatures.delete(k);
      }
    }
  }

  function schedule(delay = debounceMs): void {
    if (!started) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, delay);
  }

  /** Runs one regeneration pass now (after any running one). */
  function flush(): Promise<void> {
    const next = running.then(() => regenerate()).catch(report);
    running = next;
    return next;
  }

  // ---- Files → app ------------------------------------------------------------------------------------

  async function applyExternalEdit(record: NoteRecord): Promise<void> {
    if (record.entityType !== 'goal' || !record.entityId) return;
    const goal = await repos.goals.get(record.entityId);
    if (goal?.deletedAt !== null) return;
    const { content } = await fs.read(record.path);
    const meta = readMirrorMeta(content);
    if (meta?.llgId !== goal.id) return;
    const fm = meta.frontmatter;
    const base = signatures.get(key('goal', goal.id))?.base;
    // Without a base (first run after a restart) the file is compared with the entity itself.
    const edited = (fileValue: unknown, baseValue: unknown, entityValue: unknown): boolean =>
      base ? fileValue !== baseValue : fileValue !== entityValue;
    let changed = false;

    const status = fm.status;
    if (
      typeof status === 'string' &&
      status !== goal.status &&
      edited(status, base?.status, goal.status) &&
      (GOAL_STATUSES as readonly string[]).includes(status)
    ) {
      if (status === 'completed') await deps.goals.completeGoal(goal.id);
      else await deps.goals.setStatus(goal.id, status as SettableGoalStatus);
      changed = true;
    }
    const target = fm.target_date === undefined ? goal.targetDate : fm.target_date;
    if (
      target !== goal.targetDate &&
      edited(target, base?.targetDate, goal.targetDate) &&
      (target === null || (typeof target === 'string' && isLogicalDate(target)))
    ) {
      await deps.goals.updateGoal(goal.id, { targetDate: target });
      changed = true;
    }
    if (goal.progressMode === 'manual' && typeof fm.progress === 'number') {
      const wanted = Math.min(100, Math.max(0, Math.round(fm.progress)));
      const have = Math.round((goal.manualProgress ?? 0) * 100);
      if (wanted !== have && edited(fm.progress, base?.progress, have)) {
        await deps.goals.updateGoal(goal.id, { manualProgress: wanted / 100 });
        changed = true;
      }
    }
    for (const [milestoneId, checked] of readMilestoneChecks(content)) {
      const milestone = await repos.goals.getMilestone(milestoneId);
      if (milestone?.goalId !== goal.id || milestone.deletedAt !== null) continue;
      const done = milestone.status === 'done';
      if (done !== checked && edited(checked, base?.checks.get(milestoneId), done)) {
        if (checked) await deps.goals.completeMilestone(milestoneId);
        else await deps.goals.reopenMilestone(milestoneId);
        changed = true;
      }
    }
    // Whatever the user typed in app-owned fields, the file goes back to what the app says.
    forced.add(key('goal', goal.id));
    schedule(0);
    if (!changed && touchedAppOwnedFrontmatter(fm, goal)) {
      bus.emit({ type: 'mirror.notice', path: record.path });
    }
  }

  /** The user edited a field the app owns (it will be overwritten on the next regeneration). */
  function touchedAppOwnedFrontmatter(fm: Record<string, unknown>, goal: Goal): boolean {
    if (fm.llg_type !== 'goal') return true;
    if (typeof fm.title === 'string' && fm.title !== goal.title) return true;
    return false;
  }

  // ---- Lifecycle ----------------------------------------------------------------------------------------

  /** Starts following the bus. Call after the vault is open and scanned. */
  function start(): () => void {
    if (started) return () => undefined;
    started = true;
    unsubscribers.push(
      bus.onAny((event) => {
        if (DIRTY_EVENTS.has(event.type)) schedule();
      }),
      bus.on('note.external_change', ({ path }) => {
        const record = index.recordByPath(path);
        if (record?.kind === 'entity_mirror') {
          applyExternalEdit(record).catch(report);
        }
      }),
      bus.on('note.deleted', ({ path }) => {
        // A mirror removed outside the app comes back with the next pass.
        for (const [k, value] of signatures) if (value.path === path) signatures.delete(k);
        schedule();
      }),
      bus.on('settings.changed', ({ key: changed }) => {
        if (changed === 'vault.mirror_goals' || changed === 'vault.mirror_skills') schedule(0);
      }),
    );
    schedule(0);
    return stop;
  }

  function stop(): void {
    started = false;
    if (timer) clearTimeout(timer);
    timer = undefined;
    for (const off of unsubscribers.splice(0)) off();
  }

  return { start, stop, flush, schedule, applyExternalEdit, regenerate };
}

export type MirrorService = ReturnType<typeof createMirrorService>;
