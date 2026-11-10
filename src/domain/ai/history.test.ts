import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './chat';
import { fitHistory, sanitizeHistory } from './history';

const user = (content: string): ChatMessage => ({ role: 'user', content });
const assistant = (content: string): ChatMessage => ({ role: 'assistant', content });
const call = (id: string): ChatMessage => ({
  role: 'assistant',
  content: '',
  toolCalls: [{ id, name: 'list_goals', arguments: '{}' }],
});
const result = (id: string, content = '[]'): ChatMessage => ({
  role: 'tool',
  content,
  toolCallId: id,
});

describe('sanitizeHistory', () => {
  it('keeps complete tool rounds', () => {
    const history = [user('a'), call('c1'), result('c1'), assistant('b')];
    expect(sanitizeHistory(history)).toEqual(history);
  });

  it('drops an unanswered tool call and orphan tool results', () => {
    const history = [user('a'), call('c1'), user('again'), result('zzz'), assistant('b')];
    expect(sanitizeHistory(history)).toEqual([user('a'), user('again'), assistant('b')]);
  });

  it('drops a round that is only partly answered', () => {
    const two: ChatMessage = {
      role: 'assistant',
      content: '',
      toolCalls: [
        { id: 'a', name: 'x', arguments: '{}' },
        { id: 'b', name: 'y', arguments: '{}' },
      ],
    };
    expect(sanitizeHistory([user('q'), two, result('a')])).toEqual([user('q')]);
  });
});

describe('fitHistory', () => {
  const long = 'x'.repeat(350); // ≈ 100 tokens

  it('keeps everything when it fits', () => {
    const history = [user('hi'), assistant('hello')];
    expect(fitHistory(history, 1000)).toEqual({ kept: history, dropped: [] });
  });

  it('drops the oldest turns first and starts on a user message', () => {
    const history = [user(long), assistant(long), user(long), assistant(long), user('now')];
    const { kept, dropped } = fitHistory(history, 250);
    expect(kept[0]?.role).toBe('user');
    expect(kept.at(-1)).toEqual(user('now'));
    expect(dropped.length + kept.length).toBe(history.length);
    expect(dropped.length).toBeGreaterThan(0);
  });

  it('never drops the last user message and what follows it, however small the budget', () => {
    const history = [user(long), assistant(long), user(long), call('c1'), result('c1', long)];
    const { kept } = fitHistory(history, 1);
    expect(kept).toEqual(history.slice(2));
  });
});
