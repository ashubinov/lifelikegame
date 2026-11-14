import { beforeEach, describe, expect, it } from 'vitest';
import { extractJsonText, parsePastedPlan, problemsForModel } from '@/domain/ai/pastedPlan';
import { createProposalService, type NoteWriter } from '@/services/ai/applyProposal';
import { addPastedPlan, buildPastePlanPrompt } from '@/services/ai/pastedPlan';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

const noNotes: NoteWriter = {
  create: () => Promise.reject(new Error('no notes in this test')),
  check: () => Promise.resolve('missing'),
  trash: () => Promise.resolve(),
};

const labels = { defaultTitle: 'Pasted plan', defaultSummary: 'A pasted plan' };

/** What a chatbot site answers: chatter around a ```json block. */
function answer(plan: unknown): string {
  return `Вот план:\n\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\n\nУдачи!`;
}

const guitarPlan = {
  title: 'Блюз на гитаре',
  summary: 'Цель, этапы, навыки и первые задачи.',
  operations: [
    {
      op: 'create_goal',
      tempId: '$g1',
      title: 'Играть блюз к лету',
      areaName: 'Творчество',
      targetDate: '2027-06-01',
      progressMode: 'milestones',
    },
    {
      op: 'create_milestone',
      tempId: '$m1',
      goalRef: '$g1',
      title: 'Шаффл',
      dueDate: '2026-12-31',
    },
    { op: 'create_skill_tree', tempId: '$t1', name: 'Блюз', goalRef: '$g1' },
    {
      op: 'create_skill',
      tempId: '$s1',
      treeRef: '$t1',
      name: 'Шаффл',
      resources: [{ title: 'Blues Rhythm Guitar', kind: 'book' }],
    },
    { op: 'create_skill', tempId: '$s2', treeRef: '$t1', name: '12 тактов' },
    { op: 'create_skill_edge', fromRef: '$s1', toRef: '$s2' },
    {
      op: 'create_task',
      title: 'Отработать шаффл под метроном',
      difficulty: 'easy',
      estimateMinutes: 30,
      scheduledDate: '2026-11-08',
      goalRef: '$g1',
      milestoneRef: '$m1',
      skillRefs: [{ ref: '$s1' }],
    },
    {
      op: 'create_habit',
      tempId: '$h1',
      title: 'Разминка',
      schedule: { type: 'daily' },
      goalRef: '$g1',
    },
    {
      op: 'create_achievement',
      title: 'Первый шаффл',
      rarity: 'common',
      criteria: { type: 'skill_level', skillId: '$s1', gte: 1 },
    },
  ],
};

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

describe('reading a pasted answer', () => {
  it('finds the JSON in a fenced block or between the first and last bracket', () => {
    expect(extractJsonText('text ```json\n{"a":1}\n``` more')).toBe('{"a":1}');
    expect(extractJsonText('Here: {"a":[1]} — done')).toBe('{"a":[1]}');
    expect(extractJsonText('no json at all')).toBeNull();
  });

  it('accepts a bare array, `type` for `op`, the wire title name and trailing commas', () => {
    const plan = parsePastedPlan('[{"type":"create_goal","tempId":"$g1","titleText":"Цель",},]');
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.operations).toEqual([
      expect.objectContaining({ op: 'create_goal', title: 'Цель' }),
    ]);
    expect(plan.title).toBe('Цель');
  });

  it('says what is wrong, per operation, in words a chatbot can act on', () => {
    expect(parsePastedPlan('   ')).toEqual({ ok: false, problems: [{ code: 'empty' }] });
    expect(parsePastedPlan('{"title":"x"}')).toEqual({
      ok: false,
      problems: [{ code: 'no_operations' }],
    });
    const plan = parsePastedPlan(
      JSON.stringify({ operations: [{ op: 'create_goal', tempId: '$g1' }, { op: 'teleport' }] }),
    );
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.problems.map((p) => p.code)).toEqual(['invalid_operation', 'invalid_operation']);
    const text = problemsForModel(plan.problems);
    expect(text).toContain('operations[0] (create_goal): title');
    expect(text).toContain('send the whole corrected JSON again');
  });

  it('refuses more operations than one proposal may hold', () => {
    const operations = Array.from({ length: 61 }, (_, i) => ({
      op: 'create_task',
      title: `Task ${String(i)}`,
    }));
    expect(parsePastedPlan(JSON.stringify({ operations }))).toEqual({
      ok: false,
      problems: [{ code: 'too_many', count: 61 }],
    });
  });
});

describe('adding a pasted plan', () => {
  it('stores a pending proposal in its own conversation, with the missing area first', async () => {
    const outcome = await addPastedPlan(h.repos, answer(guitarPlan), '2026-11-07', labels);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    const proposal = await h.repos.ai.getProposal(outcome.proposalId);
    expect(proposal?.status).toBe('pending');
    expect(proposal?.title).toBe('Блюз на гитаре');
    expect(proposal?.operations[0]).toEqual({ op: 'create_area', name: 'Творчество' });
    expect(proposal?.operations).toHaveLength(guitarPlan.operations.length + 1);

    const messages = await h.repos.ai.listMessages(outcome.conversationId);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      role: 'assistant',
      content: guitarPlan.summary,
      proposalId: outcome.proposalId,
    });
    // Nothing is written before the user applies the card.
    expect((h.t.raw.prepare('SELECT COUNT(*) AS n FROM goals').get() as { n: number }).n).toBe(0);
  });

  it('applies like any other proposal', async () => {
    const outcome = await addPastedPlan(h.repos, answer(guitarPlan), '2026-11-07', labels);
    if (!outcome.ok) throw new Error('expected a valid plan');
    const proposals = createProposalService({
      repos: h.repos,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
      bus: h.bus,
      notes: noNotes,
    });
    await proposals.apply(outcome.proposalId);
    const count = (table: string): number =>
      (h.t.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(count('goals')).toBe(1);
    expect(count('skills')).toBe(2);
    expect(count('tasks')).toBe(1);
    expect(count('habits')).toBe(1);
  });

  it('rejects references that do not resolve, and stores nothing', async () => {
    const outcome = await addPastedPlan(
      h.repos,
      JSON.stringify({
        operations: [{ op: 'create_milestone', goalRef: '$g9', title: 'Этап' }],
      }),
      '2026-11-07',
      labels,
    );
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problems[0]).toMatchObject({ code: 'invalid_plan' });
    expect(problemsForModel(outcome.problems)).toContain('$g9');
    expect((await h.repos.ai.listConversations()).length).toBe(0);
  });
});

describe('the instruction for chatbot sites', () => {
  it('names the format, the date, the language and the ids the plan may attach to', async () => {
    const outcome = await addPastedPlan(h.repos, answer(guitarPlan), '2026-11-07', labels);
    if (!outcome.ok) throw new Error('expected a valid plan');
    await createProposalService({
      repos: h.repos,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
      bus: h.bus,
      notes: noNotes,
    }).apply(outcome.proposalId);
    const [goal] = await h.repos.goals.listLive();
    const prompt = await buildPastePlanPrompt(h.repos, {
      language: 'ru',
      today: '2026-11-07',
      dailyCapacityMinutes: 360,
    });
    expect(prompt).toContain('TODAY: 2026-11-07');
    expect(prompt).toContain('Russian');
    expect(prompt).toContain('"op":"create_goal"');
    expect(prompt).toContain('"type":"metric"');
    expect(prompt).toContain('MY GOAL:');
    expect(prompt).toContain(goal?.id ?? 'missing');
    expect(prompt).toContain('Творчество');
  });
});
