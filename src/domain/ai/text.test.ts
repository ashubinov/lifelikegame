import { describe, expect, it } from 'vitest';
import {
  estimateTokens,
  extractJsonObject,
  jsonModeEnvelope,
  parseQuickReplies,
  stripReasoning,
  titleFromMessage,
} from './text';

describe('stripReasoning', () => {
  it('removes finished and unfinished think blocks', () => {
    expect(stripReasoning('<think>hmm</think>\nAnswer')).toBe('Answer');
    expect(stripReasoning('Answer<think>still thinking')).toBe('Answer');
    expect(stripReasoning('plain')).toBe('plain');
  });
});

describe('parseQuickReplies', () => {
  it('splits the chips off the reply', () => {
    const parsed = parseQuickReplies(
      'Сколько времени в неделю?\nQUICK_REPLIES: 3–5 часов | «Новичок» | Не знаю',
    );
    expect(parsed.text).toBe('Сколько времени в неделю?');
    expect(parsed.quickReplies).toEqual(['3–5 часов', 'Новичок', 'Не знаю']);
  });

  it('is a no-op without the line and caps the count', () => {
    expect(parseQuickReplies('Hello')).toEqual({ text: 'Hello', quickReplies: [] });
    const many = parseQuickReplies(
      `x\nQUICK_REPLIES: ${Array.from({ length: 12 }, (_, i) => `r${String(i)}`).join(' | ')}`,
    );
    expect(many.quickReplies).toHaveLength(6);
  });
});

describe('extractJsonObject', () => {
  it('finds JSON in prose, fences and strings with braces', () => {
    expect(extractJsonObject('Here: {"a": 1}')).toEqual({ a: 1 });
    expect(extractJsonObject('```json\n{"reply":"ok","proposal":null}\n```')).toEqual({
      reply: 'ok',
      proposal: null,
    });
    expect(extractJsonObject('{"text":"a } b","n":{"x":[1,2]}}')).toEqual({
      text: 'a } b',
      n: { x: [1, 2] },
    });
    expect(extractJsonObject('no json here')).toBeUndefined();
    expect(extractJsonObject('{"broken": ')).toBeUndefined();
  });

  it('feeds the JSON-mode envelope', () => {
    expect(jsonModeEnvelope.parse({ reply: 'hi' })).toEqual({ reply: 'hi' });
    expect(jsonModeEnvelope.parse({ proposal: [{ op: 'create_goal' }] }).proposal).toHaveLength(1);
  });
});

describe('misc', () => {
  it('estimates tokens at 3.5 chars each', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('x'.repeat(35))).toBe(10);
  });

  it('shortens titles on a word boundary', () => {
    expect(titleFromMessage('  короткий   вопрос ')).toBe('короткий вопрос');
    const long = titleFromMessage(
      'Хочу выучить Rust и найти работу бэкенд-разработчиком в течение года',
    );
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(49);
  });
});
