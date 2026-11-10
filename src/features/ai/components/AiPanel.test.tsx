// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '@/domain/time';
import { currentLogicalDate } from '@/services/logicalDate';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { resetAiRuntime } from '../runtime';
import { useAiUi } from '../store';
import { AiPanel } from './AiPanel';

let env: AppEnv;
const encoder = new TextEncoder();

/** A streaming chat-completions answer made of the given JSON events. */
function sse(events: object[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events)
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const toolCall = (name: string, args: unknown) =>
  sse([
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: 'call_1', function: { name, arguments: JSON.stringify(args) } },
            ],
          },
        },
      ],
    },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
  ]);
const say = (text: string) =>
  sse([
    { choices: [{ delta: { content: text } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }] },
  ]);

beforeEach(async () => {
  env = await setupAppEnv();
  resetAiRuntime();
  useAiUi.setState({ activeId: null, streams: {}, drafts: {}, focusTick: 0 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetAiRuntime();
  env.dispose();
});

async function addProvider(): Promise<void> {
  await env.repos.ai.insertProvider({
    name: 'Fake',
    baseUrl: 'https://fake.test/v1',
    model: 'fake-model',
    priority: 1,
  });
}

describe('AiPanel', () => {
  it('asks to connect a provider when none exists', async () => {
    await renderInRouter(env, <AiPanel />);
    expect(await screen.findByText('ИИ ещё не подключён')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Подключить провайдера' })).toBeInTheDocument();
  });

  it('answers, proposes, applies a part of the proposal and takes it back', async () => {
    await addProvider();
    const planned = addDays(currentLogicalDate(), 2);
    const answers = [
      () =>
        toolCall('propose_create_tasks', {
          tasks: [
            { title: 'Прочитать главу 1', scheduledDate: planned, difficulty: 'easy' },
            { title: 'Написать первый тест', scheduledDate: planned },
          ],
          proposalTitle: 'Первая неделя',
        }),
      () => say('Я предложил две задачи на ближайшие дни.'),
    ];
    let call = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve((answers[call++] ?? answers[1])?.())),
    );

    const user = userEvent.setup();
    await renderInRouter(env, <AiPanel />);
    const box = await screen.findByRole('textbox', { name: 'Сообщение агенту' });
    await user.type(box, 'Составь план на неделю{Enter}');

    // The text streams in and the proposal card appears with its counters.
    expect(await screen.findByText('Я предложил две задачи на ближайшие дни.')).toBeInTheDocument();
    const card = await screen.findByRole('region', { name: 'Первая неделя' });
    expect(within(card).getByText(/2 задачи/)).toBeInTheDocument();
    expect(within(card).getByText('Прочитать главу 1')).toBeInTheDocument();
    // Nothing was written yet: the agent only proposes.
    expect(await env.repos.tasks.listOpenTopLevel()).toHaveLength(0);

    // Untick one task, apply the rest.
    await user.click(within(card).getByRole('checkbox', { name: 'Написать первый тест' }));
    expect(within(card).getByText(/1 задача/)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Применить выбранное' }));

    await waitFor(async () => {
      expect((await env.repos.tasks.listOpenTopLevel()).map((task) => task.title)).toEqual([
        'Прочитать главу 1',
      ]);
    });
    const applied = await within(
      await screen.findByRole('region', { name: 'Первая неделя' }),
    ).findByRole('button', {
      name: /Отменить применение/,
    });
    const created = (await env.repos.tasks.listOpenTopLevel())[0];
    expect(created).toMatchObject({ source: 'ai' });
    expect(created?.proposalId).not.toBeNull();

    // Undo: a confirmation, then the task is gone.
    await user.click(applied);
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Отменить применение' }));
    await waitFor(async () => {
      expect(await env.repos.tasks.listOpenTopLevel()).toHaveLength(0);
    });
  });

  it('shows why nothing answered and offers a retry', async () => {
    await addProvider();
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ error: { message: 'Rate limit reached for requests per day' } }),
            {
              status: 429,
              headers: { 'content-type': 'application/json', 'retry-after': '3600' },
            },
          ),
        ),
      ),
    );
    const user = userEvent.setup();
    await renderInRouter(env, <AiPanel />);
    await user.type(
      await screen.findByRole('textbox', { name: 'Сообщение агенту' }),
      'Привет{Enter}',
    );
    expect(await screen.findByText('Все провайдеры недоступны')).toBeInTheDocument();
    expect(screen.getByText(/Fake/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    // The provider now rests until the quota resets.
    const provider = (await env.repos.ai.listProviders())[0];
    expect(provider?.cooldownUntil).not.toBeNull();
  });
});
