import { beforeEach, describe, expect, it } from 'vitest';
import { FocusError, createFocusService, type FocusService } from '@/features/focus/service';
import { installActivityLog } from '@/services/activityLog';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;
let focus: FocusService;

beforeEach(() => {
  h = createHarness('2026-11-09T10:00:00.000Z');
  focus = createFocusService({
    repos: h.repos,
    clock: h.clock,
    getSettings: () => h.settings,
    timeZone: 'UTC',
    bus: h.bus,
  });
});

const sessions = () =>
  h.t.raw.prepare('SELECT * FROM focus_sessions ORDER BY started_at').all() as {
    id: string;
    task_id: string | null;
    actual_minutes: number;
    completed: number;
    ended_at: string | null;
    interrupted_reason: string | null;
  }[];

describe('starting', () => {
  it('starts a session of the configured length and announces it', async () => {
    const session = await focus.start({});
    expect(session).toMatchObject({ plannedMinutes: 25, taskId: null, endedAt: null });
    expect((await focus.current())?.id).toBe(session.id);
    expect(h.eventsOf('focus.session_started')).toEqual([
      { type: 'focus.session_started', sessionId: session.id, taskId: null, plannedMinutes: 25 },
    ]);
  });

  it('can be bound to an open task and to a custom length (clamped)', async () => {
    const task = await h.service.createTask({ title: 'write the report' });
    const session = await focus.start({ taskId: task.id, minutes: 500 });
    expect(session).toMatchObject({ taskId: task.id, plannedMinutes: 180 });
  });

  it('refuses a second session and an unknown task', async () => {
    await focus.start({});
    await expect(focus.start({})).rejects.toMatchObject({ code: 'already_running' });
    await focus.finish('stop');
    await expect(focus.start({ taskId: 'nope' })).rejects.toBeInstanceOf(FocusError);
    await expect(focus.start({ taskId: 'nope' })).rejects.toMatchObject({
      code: 'task_not_found',
    });
  });
});

describe('finishing', () => {
  it('a session that ran its time is completed: full minutes, XP and the bonus', async () => {
    const session = await focus.start({});
    h.clock.advanceMinutes(25);
    const result = await focus.finish('stop');
    // 25 min = 5 chunks × 1 XP + 5 for finishing.
    expect(result).toEqual({
      sessionId: session.id,
      minutes: 25,
      completed: true,
      abandoned: false,
      xp: 10,
    });
    expect(sessions()[0]).toMatchObject({
      actual_minutes: 25,
      completed: 1,
      interrupted_reason: null,
    });
    expect(await h.repos.xp.totalProfileXp()).toBe(10);
    expect(h.eventsOf('focus.session_ended')[0]).toMatchObject({
      sessionId: session.id,
      minutes: 25,
      completed: true,
      xp: 10,
      logicalDate: '2026-11-09',
    });
  });

  it('stopping early counts the whole minutes, pays per five minutes and no bonus', async () => {
    await focus.start({});
    h.clock.advanceMinutes(12);
    h.clock.advanceMs(40_000);
    const result = await focus.finish('stop');
    expect(result).toMatchObject({ minutes: 12, completed: false, xp: 2 });
    expect(sessions()[0]).toMatchObject({
      actual_minutes: 12,
      completed: 0,
      interrupted_reason: 'stopped',
    });
  });

  it('stopping at once records nothing worth XP', async () => {
    await focus.start({});
    const result = await focus.finish('stop');
    expect(result).toMatchObject({ minutes: 0, completed: false, xp: 0 });
    expect(await h.repos.xp.totalProfileXp()).toBe(0);
  });

  it('a forgotten timer is still just the planned time', async () => {
    await focus.start({});
    h.clock.advanceHours(9);
    const result = await focus.finish('stop');
    expect(result).toMatchObject({ minutes: 25, completed: true, xp: 10 });
    // The session ended at its planned end, not nine hours later.
    expect(sessions()[0]?.ended_at).toBe('2026-11-09T10:25:00.000Z');
  });

  it('does nothing when no session is running, and never pays twice', async () => {
    expect(await focus.finish('stop')).toBeUndefined();
    await focus.start({});
    h.clock.advanceMinutes(25);
    await focus.finish('timer');
    expect(await focus.finish('timer')).toBeUndefined();
    expect(await h.repos.xp.totalProfileXp()).toBe(10);
  });

  it('respects the XP rate setting', async () => {
    h.configure({ 'xp.focus_per_5min': 3 });
    await focus.start({});
    h.clock.advanceMinutes(25);
    expect((await focus.finish('stop'))?.xp).toBe(5 * 3 + 5);
  });
});

describe('strict mode and skills (M9)', () => {
  it('strict: stopping early abandons the session and pays nothing', async () => {
    h.configure({ 'focus.strict': true });
    await focus.start({});
    h.clock.advanceMinutes(12);
    const result = await focus.finish('stop');
    expect(result).toMatchObject({ minutes: 12, completed: false, abandoned: true, xp: 0 });
    expect(sessions()[0]).toMatchObject({ interrupted_reason: 'abandoned', completed: 0 });
    expect(await h.repos.xp.totalProfileXp()).toBe(0);
    expect(h.eventsOf('focus.session_ended')[0]).toMatchObject({ abandoned: true, xp: 0 });
  });

  it('strict does not touch a session that ran its time', async () => {
    h.configure({ 'focus.strict': true });
    await focus.start({});
    h.clock.advanceMinutes(25);
    expect(await focus.finish('timer')).toMatchObject({
      completed: true,
      abandoned: false,
      xp: 10,
    });
  });

  it("focus XP is shared with the linked task's skills", async () => {
    const tree = await h.skills.createTree({ name: 'Rust' });
    const skill = await h.skills.createSkill(tree.id, { name: 'Ownership' });
    const task = await h.service.createTask({ title: 'read the book' });
    await h.repos.skills.setTaskSkills(task.id, [{ skillId: skill.id, weight: 1 }]);
    await focus.start({ taskId: task.id });
    h.clock.advanceMinutes(25);
    await focus.finish('timer');
    expect((await h.repos.skills.xpTotals()).get(skill.id)).toBe(10);
    expect(await h.repos.xp.totalProfileXp()).toBe(10);
    expect(h.eventsOf('skill.xp_gained')).toHaveLength(1);
  });
});

describe('restoring after a restart', () => {
  it('leaves a session that is still running alone', async () => {
    await focus.start({});
    h.clock.advanceMinutes(10);
    expect(await focus.finishIfDue()).toBeUndefined();
    expect(await focus.current()).toBeDefined();
  });

  it('finishes a session whose time ran out while the app was closed', async () => {
    await focus.start({ minutes: 30 });
    h.clock.advanceHours(5); // the app was closed
    const result = await focus.finishIfDue();
    expect(result).toMatchObject({ minutes: 30, completed: true });
    expect(await focus.current()).toBeUndefined();
  });
});

describe('what the rest of the app sees', () => {
  it('the finished session is logged and counts for the stats and achievements data', async () => {
    installActivityLog({
      repos: h.repos,
      bus: h.bus,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
      onError: (error) => {
        throw error instanceof Error ? error : new Error(String(error));
      },
    });
    await focus.start({});
    h.clock.advanceMinutes(25);
    await focus.finish('stop');
    await new Promise((resolve) => setTimeout(resolve, 20));

    const types = (await h.repos.activity.list()).map((entry) => entry.type);
    expect(types).toContain('focus.session_ended');
    expect(await h.repos.facts.focusSessions()).toHaveLength(1);
    const bounds = { start: '2026-11-09T00:00:00.000Z', end: '2026-11-10T00:00:00.000Z' };
    expect(await h.repos.stats.focusMinutes(bounds)).toBe(25);
  });

  it('time by goal counts tracked focus minutes instead of the estimate', async () => {
    const goal = await h.goals.createGoal({ title: 'Rust' });
    const task = await h.service.createTask({
      title: 'chapter',
      goalId: goal.id,
      estimateMinutes: 90,
    });
    await focus.start({ taskId: task.id });
    h.clock.advanceMinutes(25);
    await focus.finish('stop');
    await h.service.completeTask(task.id);

    const bounds = { start: '2026-11-09T00:00:00.000Z', end: '2026-11-10T00:00:00.000Z' };
    const rows = await h.repos.stats.timeRows('2026-11-09', '2026-11-09', bounds);
    expect(rows).toEqual([{ goalId: goal.id, areaId: null, minutes: 25, skills: [] }]);
  });
});
