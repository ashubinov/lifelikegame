import { beforeEach, describe, expect, it } from 'vitest';
import {
  AllProvidersFailedError,
  EmptyAnswerError,
  ProviderError,
  type ChatChunk,
  type ChatRequest,
} from '@/domain/ai/chat';
import type { AiProvider } from '@/domain/ai/types';
import { createAgent, type AgentEvent } from '@/services/ai/agent';
import type { Router, RouterEvent } from '@/services/ai/router';
import { createHarness, type Harness } from './utils/harness';

let h: Harness;

const provider: AiProvider = {
  id: 'p1',
  name: 'Fake',
  kind: 'openai_compatible',
  baseUrl: 'https://fake.test/v1',
  model: 'fake-model',
  enabled: true,
  priority: 1,
  supportsTools: true,
  supportsJson: true,
  contextTokens: null,
  rpmLimit: null,
  rpdLimit: null,
  tpmLimit: null,
  extraHeaders: {},
  keyRef: null,
  cooldownUntil: null,
  createdAt: '2026-11-07T12:00:00.000Z',
  updatedAt: '2026-11-07T12:00:00.000Z',
};

type Step = ChatChunk[] | Error | ((request: ChatRequest) => ChatChunk[] | Error);

interface FakeRouter {
  router: Router;
  requests: ChatRequest[];
}

/** A router that answers from a script, one step per model call. */
function fakeRouter(steps: Step[], options: { tools?: boolean } = {}): FakeRouter {
  const requests: ChatRequest[] = [];
  let call = 0;
  const router: Router = {
    plan: (needs) =>
      Promise.resolve({
        candidates: needs.tools && options.tools === false ? [] : [{ id: 'p1' } as never],
        skipped: [],
        enabledCount: 1,
      }),
    chat: (request) =>
      (async function* (): AsyncGenerator<RouterEvent> {
        await Promise.resolve();
        requests.push(request);
        const step = steps[call] ?? steps.at(-1) ?? [];
        call += 1;
        const resolved = typeof step === 'function' ? step(request) : step;
        if (resolved instanceof Error) throw resolved;
        yield { type: 'attempt', provider };
        for (const chunk of resolved) yield chunk;
      })(),
  };
  return { router, requests };
}

const say = (text: string): ChatChunk[] => [
  { type: 'text', delta: text },
  { type: 'finish', reason: 'stop' },
];
const call = (name: string, args: unknown, id = `call_${name}`): ChatChunk[] => [
  { type: 'tool_call', index: 0, id, name, argumentsDelta: JSON.stringify(args) },
  { type: 'finish', reason: 'tool_calls' },
];

async function run(
  fake: FakeRouter,
  input: {
    mode?: Parameters<typeof h.repos.ai.insertConversation>[0]['mode'];
    text?: string;
    conversationId?: string;
    signal?: AbortSignal;
  },
): Promise<{ events: AgentEvent[]; conversationId: string }> {
  const agent = createAgent({
    repos: h.repos,
    router: fake.router,
    clock: h.clock,
    getSettings: () => h.settings,
    timeZone: 'UTC',
  });
  const conversationId =
    input.conversationId ??
    (await h.repos.ai.insertConversation({ mode: input.mode ?? 'chat' })).id;
  const events: AgentEvent[] = [];
  for await (const event of agent.runTurn({
    conversationId,
    text: input.text,
    signal: input.signal,
  })) {
    events.push(event);
  }
  return { events, conversationId };
}

const types = (events: AgentEvent[]): string[] => events.map((e) => e.type);

beforeEach(() => {
  h = createHarness('2026-11-07T12:00:00.000Z');
});

describe('a plain turn', () => {
  it('stores the question and the answer and names the conversation', async () => {
    const fake = fakeRouter([say('Привет! Чем помочь?')]);
    const { events, conversationId } = await run(fake, {
      text: 'Хочу выучить Rust и найти работу бэкенд-разработчиком',
    });
    expect(types(events)).toEqual(['user_message', 'attempt', 'text', 'message', 'done']);

    const messages = await h.repos.ai.listMessages(conversationId);
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Хочу выучить Rust и найти работу бэкенд-разработчиком'],
      ['assistant', 'Привет! Чем помочь?'],
    ]);
    expect(messages[1]).toMatchObject({ providerId: 'p1', model: 'fake-model', promptVersion: 1 });
    expect((await h.repos.ai.getConversation(conversationId))?.title).toContain(
      'Хочу выучить Rust',
    );
  });

  it('sends the system prompt with the context, language and tools of its mode', async () => {
    const fake = fakeRouter([say('ok')]);
    await run(fake, { mode: 'day_planner', text: 'plan my day' });
    const request = fake.requests[0];
    const system = request?.messages[0];
    expect(system?.role).toBe('system');
    expect(system?.content).toContain('Always answer in Russian');
    expect(system?.content).toContain('<user_context>');
    expect(system?.content).toContain('MODE: day planner');
    expect(request?.tools?.map((t) => t.name)).toContain('propose_update_task');
    expect(request?.tools?.map((t) => t.name)).not.toContain('propose_create_goal');
    expect(request?.tools?.length).toBeLessThanOrEqual(20);
    expect(request?.temperature).toBeGreaterThanOrEqual(0.3);
    expect(request?.temperature).toBeLessThanOrEqual(0.5);
  });

  it('keeps the bio and notes out of the context when the user does not share them', async () => {
    await h.repos.profile.update({ bio: 'SECRET BIO TEXT' });
    h.configure({ 'ai.share_bio': false });
    const fake = fakeRouter([say('ok')]);
    await run(fake, { text: 'hi' });
    expect(fake.requests[0]?.messages[0]?.content).not.toContain('SECRET BIO TEXT');

    h.configure({ 'ai.share_bio': true });
    const again = fakeRouter([say('ok')]);
    await run(again, { text: 'hi' });
    expect(again.requests[0]?.messages[0]?.content).toContain('SECRET BIO TEXT');
  });
});

describe('the tool loop', () => {
  it('answers read tools from the database and asks again', async () => {
    await h.goals.createGoal({ title: 'Run a half marathon' });
    const fake = fakeRouter([call('list_goals', {}), say('Вижу цель «Run a half marathon».')]);
    const { events, conversationId } = await run(fake, { text: 'какие у меня цели?' });

    expect(types(events)).toContain('tool_start');
    expect(events.find((e) => e.type === 'tool_end')).toMatchObject({ ok: true });
    const second = fake.requests[1];
    const toolMessage = second?.messages.find((m) => m.role === 'tool');
    expect(toolMessage?.content).toContain('Run a half marathon');
    expect(
      second?.messages.some(
        (m) => m.role === 'assistant' && m.toolCalls?.[0]?.name === 'list_goals',
      ),
    ).toBe(true);

    const stored = await h.repos.ai.listMessages(conversationId);
    expect(stored.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    expect(stored[1]?.toolCalls?.[0]?.name).toBe('list_goals');
    expect(stored[2]?.toolCallId).toBe('call_list_goals');
  });

  it('tells the model about unknown tools and bad arguments instead of failing', async () => {
    const fake = fakeRouter([
      call('delete_everything', {}),
      call('list_tasks', { limit: 'lots' }),
      say('done'),
    ]);
    const { events } = await run(fake, { text: 'x' });
    expect(
      events.filter((e) => e.type === 'tool_end').map((e) => (e as { ok: boolean }).ok),
    ).toEqual([false, false]);
    const toolTexts =
      fake.requests[2]?.messages.filter((m) => m.role === 'tool').map((m) => m.content) ?? [];
    expect(toolTexts[0]).toContain('Unknown tool');
    expect(toolTexts[1]).toContain('Invalid arguments');
  });

  it('forces an answer after eight tool rounds', async () => {
    const endless = fakeRouter([
      (request) => (request.tools ? call('get_overview', {}) : say('Хватит инструментов.')),
    ]);
    const { events } = await run(endless, { text: 'x' });
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(8);
    expect(endless.requests).toHaveLength(9);
    expect(endless.requests.at(-1)?.tools).toBeUndefined();
    expect(
      events.some((e) => e.type === 'message' && e.message.content === 'Хватит инструментов.'),
    ).toBe(true);
  });
});

describe('proposals', () => {
  const tasksCall = (tasks: unknown[]) =>
    call('propose_create_tasks', { tasks, proposalTitle: 'Первая неделя' });

  it('collects propose_* calls into ONE pending proposal and writes nothing', async () => {
    const fake = fakeRouter([
      call(
        'propose_create_goal',
        { tempId: '$g1', title: 'Run 21 km', targetDate: '2027-03-01' },
        'c1',
      ),
      tasksCall([
        { title: 'Run 3 km', goalRef: '$g1', scheduledDate: '2026-11-09', difficulty: 'easy' },
      ]),
      say('Я предложил цель и первую задачу.'),
    ]);
    const { events, conversationId } = await run(fake, {
      mode: 'goal_interview',
      text: 'half marathon',
    });

    const proposalEvent = events.find((e) => e.type === 'proposal');
    expect(proposalEvent).toBeTruthy();
    const proposals = await h.repos.ai.listProposals(conversationId);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      status: 'pending',
      title: 'Первая неделя',
      summary: 'Я предложил цель и первую задачу.',
    });
    expect(proposals[0]?.operations.map((o) => o.op)).toEqual(['create_goal', 'create_task']);

    // The assistant message that ended the turn points at the proposal.
    const messages = await h.repos.ai.listMessages(conversationId);
    expect(messages.at(-1)?.proposalId).toBe(proposals[0]?.id);
    // Nothing was written to the user's data.
    expect(await h.repos.goals.listLive()).toEqual([]);
    expect((await h.repos.tasks.listOpenTopLevel()).length).toBe(0);
  });

  it('keeps what was proposed when every provider fails later in the turn', async () => {
    const fake = fakeRouter([
      call('propose_create_goal', { tempId: '$g1', title: 'Learn Rust' }, 'c1'),
      [
        { type: 'text', delta: 'Первая часть отправлена! Теперь задачи:' },
        ...call('propose_create_tasks', {
          tasks: [{ title: 'Read chapter 1', goalRef: '$g1', scheduledDate: '2026-11-09' }],
        }),
      ],
      new AllProvidersFailedError([], null, false),
    ]);
    const { events, conversationId } = await run(fake, { mode: 'goal_interview', text: 'rust' });

    expect(types(events)).toContain('error');
    const proposals = await h.repos.ai.listProposals(conversationId);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.status).toBe('pending');
    expect(proposals[0]?.operations.map((o) => o.op)).toEqual(['create_goal', 'create_task']);
    // The card hangs on the last assistant message, so the transcript shows it.
    const messages = await h.repos.ai.listMessages(conversationId);
    const owner = messages.find((m) => m.proposalId === proposals[0]?.id);
    expect(owner?.role).toBe('assistant');
    expect(events.findIndex((e) => e.type === 'proposal')).toBeLessThan(
      events.findIndex((e) => e.type === 'error'),
    );
  });

  it('keeps what was proposed when the user presses stop', async () => {
    const controller = new AbortController();
    const fake = fakeRouter([
      call('propose_create_goal', { tempId: '$g1', title: 'Learn Rust' }, 'c1'),
      () => {
        controller.abort();
        return new ProviderError('aborted', 'stopped');
      },
    ]);
    const { events, conversationId } = await run(fake, {
      mode: 'goal_interview',
      text: 'rust',
      signal: controller.signal,
    });
    expect(types(events)).toContain('stopped');
    const proposals = await h.repos.ai.listProposals(conversationId);
    expect(proposals[0]?.operations.map((o) => o.op)).toEqual(['create_goal']);
  });

  it('sends validation errors back to the model, which fixes the call in the same turn', async () => {
    const fake = fakeRouter([
      tasksCall([{ title: 'Orphan', milestoneRef: '$m9' }]),
      tasksCall([{ title: 'Fixed task' }]),
      say('Готово.'),
    ]);
    const { conversationId } = await run(fake, { mode: 'chat', text: 'add a task' });
    const toolReplies = fake.requests[1]?.messages.filter((m) => m.role === 'tool') ?? [];
    expect(toolReplies[0]?.content).toContain('milestoneRef $m9 is not defined');
    expect(toolReplies[0]?.content).toContain('Nothing was added');
    const proposal = (await h.repos.ai.listProposals(conversationId))[0];
    expect(proposal?.operations).toHaveLength(1);
    expect(proposal?.operations[0]).toMatchObject({ title: 'Fixed task' });
  });

  it('creates an area operation for a goal in a new life area', async () => {
    const fake = fakeRouter([
      call('propose_create_goal', { tempId: '$g1', title: 'Learn guitar', areaName: 'Music' }),
      say('ok'),
    ]);
    const { conversationId } = await run(fake, { mode: 'goal_interview', text: 'guitar' });
    const proposal = (await h.repos.ai.listProposals(conversationId))[0];
    expect(proposal?.operations.map((o) => o.op)).toEqual(['create_area', 'create_goal']);
  });

  it('rejects a skill cycle and an invalid achievement DSL with readable errors', async () => {
    const fake = fakeRouter([
      call('propose_create_skill_tree', { tempId: '$t', name: 'Tree' }),
      call('propose_create_skills', {
        skills: [
          { tempId: '$a', treeRef: '$t', name: 'A' },
          { tempId: '$b', treeRef: '$t', name: 'B' },
        ],
        edges: [
          { fromRef: '$a', toRef: '$b' },
          { fromRef: '$b', toRef: '$a' },
        ],
      }),
      call('propose_create_achievements', {
        achievements: [
          {
            title: 'Bad',
            rarity: 'rare',
            criteria: { type: 'metric', metric: 'telepathy', gte: 1 },
          },
        ],
      }),
      say('stop'),
    ]);
    await run(fake, { mode: 'chat', text: 'tree' });
    const replies =
      fake.requests[3]?.messages.filter((m) => m.role === 'tool').map((m) => m.content) ?? [];
    expect(replies[1]).toContain('would create a cycle');
    expect(replies[2]).toContain('not valid DSL');
  });

  it('recovers a proposal that a weaker model wrote as JSON in its message', async () => {
    const text =
      'Вот план:\n```json\n{"proposal":[{"op":"create_task","title":"Run 3 km","scheduledDate":"2026-11-09"}]}\n```\nУдачи!';
    const { events, conversationId } = await run(fakeRouter([say(text)]), {
      mode: 'chat',
      text: 'plan',
    });
    expect(events.some((e) => e.type === 'notice' && e.kind === 'recovered_proposal')).toBe(true);
    const proposal = (await h.repos.ai.listProposals(conversationId))[0];
    expect(proposal?.operations).toHaveLength(1);
    const reply = (await h.repos.ai.listMessages(conversationId)).at(-1);
    expect(reply?.content).not.toContain('"proposal"');
    expect(reply?.content).toContain('Удачи!');
  });

  it('does not recover JSON that fails validation', async () => {
    const text = '{"proposal":[{"op":"create_task","title":"Past","scheduledDate":"2020-01-01"}]}';
    const { conversationId } = await run(fakeRouter([say(text)]), { mode: 'chat', text: 'plan' });
    expect(await h.repos.ai.listProposals(conversationId)).toEqual([]);
  });

  it('can withdraw the last answer and its pending proposal to run it again', async () => {
    const fake = fakeRouter([tasksCall([{ title: 'T' }]), say('Предложил.')]);
    const { conversationId } = await run(fake, { mode: 'chat', text: 'go' });
    const agent = createAgent({
      repos: h.repos,
      router: fake.router,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
    });
    expect(await agent.rewindLastAnswer(conversationId)).toBe(true);
    expect((await h.repos.ai.listMessages(conversationId)).map((m) => m.role)).toEqual(['user']);
    expect((await h.repos.ai.listProposals(conversationId))[0]?.status).toBe('rejected');
  });
});

describe('JSON mode (no provider supports tools)', () => {
  const reply = (body: unknown): ChatChunk[] => say(JSON.stringify(body));

  it('puts the data in the prompt, asks for one JSON object and builds the proposal from it', async () => {
    await h.goals.createGoal({ title: 'Existing goal' });
    const fake = fakeRouter(
      [
        reply({
          reply: 'Вот задача.',
          proposal: [{ op: 'create_task', title: 'Write tests', scheduledDate: '2026-11-09' }],
        }),
      ],
      { tools: false },
    );
    const { events, conversationId } = await run(fake, { mode: 'day_planner', text: 'plan' });
    const request = fake.requests[0];
    expect(request?.tools).toBeUndefined();
    expect(request?.jsonMode).toBe(true);
    expect(request?.messages[0]?.content).toContain('TOOLS ARE NOT AVAILABLE');
    expect(request?.messages[0]?.content).toContain('<data tool="list_goals">');
    expect(request?.messages[0]?.content).toContain('Existing goal');
    expect(events.some((e) => e.type === 'notice' && e.kind === 'json_mode')).toBe(true);

    const messages = await h.repos.ai.listMessages(conversationId);
    expect(messages.at(-1)?.content).toBe('Вот задача.');
    expect((await h.repos.ai.listProposals(conversationId))[0]?.operations).toHaveLength(1);
  });

  it('asks once to fix broken JSON, then falls back to plain text', async () => {
    const fake = fakeRouter([say('not json at all'), say('still not json')], { tools: false });
    const { events, conversationId } = await run(fake, { mode: 'chat', text: 'hi' });
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]?.messages.at(-1)?.content).toContain('ONLY one JSON object');
    expect(events.some((e) => e.type === 'notice' && e.kind === 'invalid_proposal')).toBe(true);
    expect((await h.repos.ai.listMessages(conversationId)).at(-1)?.content).toBe('still not json');
    expect(await h.repos.ai.listProposals(conversationId)).toEqual([]);
  });

  it('repairs a proposal with problems using the validation errors', async () => {
    const fake = fakeRouter(
      [
        reply({
          reply: 'v1',
          proposal: [{ op: 'create_task', title: 'Bad', milestoneRef: '$m1' }],
        }),
        reply({ reply: 'v2', proposal: [{ op: 'create_task', title: 'Good' }] }),
      ],
      { tools: false },
    );
    const { conversationId } = await run(fake, { mode: 'chat', text: 'x' });
    expect(fake.requests[1]?.messages.at(-1)?.content).toContain('milestoneRef $m1 is not defined');
    expect((await h.repos.ai.listProposals(conversationId))[0]?.operations[0]).toMatchObject({
      title: 'Good',
    });
  });
});

describe('failures and stopping', () => {
  it('reports unavailable providers and continues the same turn on retry', async () => {
    const failing = fakeRouter([
      new AllProvidersFailedError(
        [
          {
            providerId: 'p1',
            providerName: 'Fake',
            code: 'rate_limited',
            message: 'limit',
            retryAt: '2026-11-07T12:01:00.000Z',
          },
        ],
        '2026-11-07T12:01:00.000Z',
        false,
      ),
    ]);
    const first = await run(failing, { text: 'question' });
    const error = first.events.find((e) => e.type === 'error');
    expect(error?.error).toBeInstanceOf(AllProvidersFailedError);
    expect((await h.repos.ai.listMessages(first.conversationId)).map((m) => m.role)).toEqual([
      'user',
    ]);

    const working = fakeRouter([say('Now it works')]);
    const retry = await run(working, { conversationId: first.conversationId });
    expect(types(retry.events)).not.toContain('user_message');
    expect((await h.repos.ai.listMessages(first.conversationId)).map((m) => m.role)).toEqual([
      'user',
      'assistant',
    ]);
    // The retry saw the original question.
    expect(working.requests[0]?.messages.at(-1)).toMatchObject({
      role: 'user',
      content: 'question',
    });
  });

  it('keeps the partial text when the user presses Stop', async () => {
    const controller = new AbortController();
    const router: Router = {
      plan: () =>
        Promise.resolve({ candidates: [{ id: 'p1' } as never], skipped: [], enabledCount: 1 }),
      chat: () =>
        (async function* (): AsyncGenerator<RouterEvent> {
          await Promise.resolve();
          yield { type: 'attempt', provider };
          yield { type: 'text', delta: 'Half of an ans' };
          controller.abort();
          throw new ProviderError('aborted', 'cancelled');
        })(),
    };
    const { events, conversationId } = await run(
      { router, requests: [] },
      { text: 'long question', signal: controller.signal },
    );
    expect(types(events)).toContain('stopped');
    expect((await h.repos.ai.listMessages(conversationId)).at(-1)).toMatchObject({
      role: 'assistant',
      content: 'Half of an ans',
    });
  });
});

describe('long conversations', () => {
  it('drops the oldest turns to fit the window and sends a summary instead', async () => {
    const conversation = await h.repos.ai.insertConversation({ mode: 'chat', title: 'long' });
    const filler = 'слово '.repeat(900);
    for (let i = 0; i < 12; i += 1) {
      await h.repos.ai.insertMessage({
        conversationId: conversation.id,
        role: 'user',
        content: `вопрос ${String(i)} ${filler}`,
      });
      await h.repos.ai.insertMessage({
        conversationId: conversation.id,
        role: 'assistant',
        content: `ответ ${String(i)} ${filler}`,
      });
    }
    const fake = fakeRouter([
      (request) =>
        request.maxTokens === 350
          ? say('Краткое содержание: пользователь хочет выучить Rust.')
          : say('ok'),
    ]);
    await run(fake, { conversationId: conversation.id, text: 'последний вопрос' });
    const final = fake.requests.at(-1);
    expect(final?.messages.length).toBeLessThan(26);
    expect(final?.messages.at(-1)).toMatchObject({ role: 'user', content: 'последний вопрос' });
    expect(final?.messages[0]?.content).toContain('shortened');
    expect(final?.messages[0]?.content).toContain('<earlier_conversation_summary>');
  });
});

describe('one-off completions', () => {
  it('runs a mode without storing anything (tip of the day)', async () => {
    const fake = fakeRouter([
      call('get_stats', { range: '30d' }),
      say('Вы выполняете больше задач по утрам.'),
    ]);
    const agent = createAgent({
      repos: h.repos,
      router: fake.router,
      clock: h.clock,
      getSettings: () => h.settings,
      timeZone: 'UTC',
    });
    const result = await agent.completeOnce({ mode: 'tip_of_day', text: 'tip' });
    expect(result.text).toBe('Вы выполняете больше задач по утрам.');
    expect(fake.requests[0]?.tools?.map((t) => t.name).sort()).toEqual([
      'get_overview',
      'get_stats',
    ]);
    expect(await h.repos.ai.listConversations()).toEqual([]);
  });
});

describe('a reasoning model', () => {
  it('shows its thinking as progress only, and stores just the answer', async () => {
    const fake = fakeRouter([
      [
        { type: 'reasoning', delta: 'x'.repeat(130) },
        { type: 'text', delta: 'Готово.' },
        { type: 'finish', reason: 'stop' },
      ],
    ]);
    const { events, conversationId } = await run(fake, { text: 'Привет' });
    expect(events.filter((e) => e.type === 'thinking')).toEqual([{ type: 'thinking', chars: 130 }]);
    expect(events.some((e) => e.type === 'error')).toBe(false);
    const stored = await h.repos.ai.listMessages(conversationId);
    expect(stored.filter((m) => m.role === 'assistant').map((m) => m.content)).toEqual(['Готово.']);
  });
});

describe('an answer with no words', () => {
  const cutOff: ChatChunk[] = [{ type: 'finish', reason: 'length' }];

  it('asks again with a larger output limit when the budget went on thinking', async () => {
    const fake = fakeRouter([cutOff, say('Теперь есть слова.')]);
    const { events, conversationId } = await run(fake, { text: 'Привет' });
    expect(events.some((e) => e.type === 'error')).toBe(false);
    const base = h.settings['ai.max_output_tokens'];
    expect(fake.requests.map((r) => r.maxTokens)).toEqual([base, base * 4]);
    const stored = await h.repos.ai.listMessages(conversationId);
    expect(stored.filter((m) => m.role === 'assistant').map((m) => m.content)).toEqual([
      'Теперь есть слова.',
    ]);
  });

  it('fails with a clear error, and stores nothing, when even the larger limit is not enough', async () => {
    const fake = fakeRouter([cutOff]);
    const { events, conversationId } = await run(fake, { text: 'Привет' });
    const failure = events.find((e) => e.type === 'error');
    expect(failure?.type === 'error' ? failure.error : null).toBeInstanceOf(EmptyAnswerError);
    expect(failure?.type === 'error' ? failure.error : null).toMatchObject({
      reason: 'length',
      model: 'fake-model',
    });
    expect(fake.requests).toHaveLength(2);
    const stored = await h.repos.ai.listMessages(conversationId);
    expect(stored.filter((m) => m.role === 'assistant')).toHaveLength(0);
    expect(types(events).at(-1)).toBe('done');
  });

  it('does not retry an empty answer that was not cut off', async () => {
    const fake = fakeRouter([[{ type: 'finish', reason: 'stop' }]]);
    const { events } = await run(fake, { text: 'Привет' });
    const failure = events.find((e) => e.type === 'error');
    expect(failure?.type === 'error' ? failure.error : null).toMatchObject({ reason: 'empty' });
    expect(fake.requests).toHaveLength(1);
  });
});
