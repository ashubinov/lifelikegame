/**
 * A scripted stand-in for a model, used by `pnpm ai:eval --mock` and the tests of the evaluation
 * itself. It behaves like a well-mannered model: asks its questions first, then proposes a complete
 * plan through the propose_* tools, one call per round, and ends with a short text in Russian.
 */
import type { ChatChunk, ChatMessage, ChatRequest } from '../../src/domain/ai/chat';
import { addDays } from '../../src/domain/time';
import type { ChatProvider } from '../../src/services/ai/providers/types';

function todayOf(messages: readonly ChatMessage[]): string {
  const system = messages.find((message) => message.role === 'system')?.content ?? '';
  return /TODAY: (\d{4}-\d{2}-\d{2})/.exec(system)?.[1] ?? '2026-11-09';
}

const text = (value: string): ChatChunk[] => [
  { type: 'text', delta: value },
  { type: 'finish', reason: 'stop' },
];

const call = (name: string, args: unknown): ChatChunk[] => [
  { type: 'tool_call', index: 0, id: `call_${name}`, name, argumentsDelta: JSON.stringify(args) },
  { type: 'finish', reason: 'tool_calls' },
];

export function createMockProvider(): ChatProvider {
  return {
    chat(request: ChatRequest): AsyncIterable<ChatChunk> {
      const { messages } = request;
      const today = todayOf(messages);
      const users = messages.filter((message) => message.role === 'user').length;
      const lastUserAt = messages.map((m) => m.role).lastIndexOf('user');
      const rounds = messages
        .slice(lastUserAt + 1)
        .filter((message) => message.role === 'tool').length;
      const day = (offset: number): string => addDays(today, offset);

      let chunks: ChatChunk[];
      if (users < 2) {
        chunks = text(
          'Хорошая цель. Уточню пару деталей: зачем это вам, какой срок, какой у вас сейчас уровень и сколько времени в неделю вы готовы уделять?\nQUICK_REPLIES: 3–5 часов в неделю | 8 часов в неделю | Новичок',
        );
      } else if (rounds === 0) {
        chunks = call('propose_create_goal', {
          tempId: '$g1',
          title: 'Главная цель',
          why: 'Это важно для меня',
          size: 'large',
          targetDate: day(365),
          proposalTitle: 'План на первые недели',
        });
      } else if (rounds === 1) {
        chunks = call('propose_create_milestones', {
          milestones: [
            { tempId: '$m1', goalRef: '$g1', title: 'Основы', dueDate: day(60), order: 1 },
            { tempId: '$m2', goalRef: '$g1', title: 'Практика', dueDate: day(180), order: 2 },
            { tempId: '$m3', goalRef: '$g1', title: 'Результат', dueDate: day(360), order: 3 },
          ],
        });
      } else if (rounds === 2) {
        chunks = call('propose_create_tasks', {
          tasks: Array.from({ length: 6 }, (_, index) => ({
            title: `Выполнить шаг ${String(index + 1)} из плана`,
            difficulty: 'easy',
            estimateMinutes: 45,
            scheduledDate: day(index + 1),
            goalRef: '$g1',
            milestoneRef: '$m1',
          })),
        });
      } else if (rounds === 3) {
        chunks = call('propose_create_skill_tree', {
          tempId: '$tr1',
          name: 'Дерево навыков',
          goalRef: '$g1',
        });
      } else if (rounds === 4) {
        chunks = call('propose_create_skills', {
          skills: ['$a', '$b', '$c', '$d', '$e', '$f'].map((tempId, index) => ({
            tempId,
            treeRef: '$tr1',
            name: `Навык ${String(index + 1)}`,
            masteryCriteria: 'Уверенно применяю без подсказок',
          })),
          edges: [
            { fromRef: '$a', toRef: '$c' },
            { fromRef: '$b', toRef: '$c' },
            { fromRef: '$c', toRef: '$d' },
            { fromRef: '$c', toRef: '$e' },
            { fromRef: '$d', toRef: '$f' },
            { fromRef: '$e', toRef: '$f' },
          ],
        });
      } else if (rounds === 5) {
        chunks = call('propose_create_achievements', {
          achievements: [
            {
              title: 'Первый шаг',
              description: 'Выполните первую задачу цели',
              rarity: 'common',
              criteria: {
                type: 'metric',
                metric: 'tasks_completed',
                gte: 1,
                filter: { goalId: '$g1' },
              },
            },
            {
              title: 'Неделя подряд',
              description: 'Серия из 7 дней',
              rarity: 'uncommon',
              criteria: { type: 'streak', scope: 'global', gte: 7 },
            },
            {
              title: 'Цель достигнута',
              description: 'Завершите главную цель',
              rarity: 'epic',
              hidden: true,
              criteria: { type: 'goal_completed', goalId: '$g1' },
            },
          ],
        });
      } else {
        chunks = text(
          'Я предложил цель, этапы, задачи на первую неделю, дерево навыков и достижения. Проверьте план и примените то, что подходит.',
        );
      }
      return (async function* () {
        await Promise.resolve();
        yield* chunks;
      })();
    },
    listModels: () => Promise.resolve([{ id: 'mock' }]),
    test: () => Promise.resolve({ ok: true, latencyMs: 1, supportsTools: true }),
  };
}
