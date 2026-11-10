import { describe, expect, it } from 'vitest';
import type { AiMessageRecord, AiProposalRecord } from '@/domain/ai/types';
import { buildTranscript, toolFailed } from './transcript';

let counter = 0;
function message(over: Partial<AiMessageRecord>): AiMessageRecord {
  counter += 1;
  return {
    id: `m${String(counter)}`,
    conversationId: 'c',
    role: 'user',
    content: '',
    toolCalls: null,
    toolCallId: null,
    providerId: null,
    proposalId: null,
    model: null,
    promptVersion: null,
    createdAt: '2026-11-09T10:00:00.000Z',
    ...over,
  };
}

describe('buildTranscript', () => {
  it('merges tool rounds into one block and pairs calls with their results', () => {
    const items = buildTranscript(
      [
        message({ role: 'user', content: 'hi' }),
        message({
          role: 'assistant',
          toolCalls: [{ id: 'a', name: 'list_goals', arguments: '{}' }],
        }),
        message({ role: 'tool', toolCallId: 'a', content: '[{"id":"g"}]' }),
        message({
          role: 'assistant',
          toolCalls: [{ id: 'b', name: 'get_goal', arguments: '{"goalId":"g"}' }],
        }),
        message({ role: 'tool', toolCallId: 'b', content: '{"ok":false,"error":"No goal"}' }),
        message({
          role: 'assistant',
          toolCalls: [{ id: 'c', name: 'get_stats', arguments: '{}' }],
        }),
        message({ role: 'assistant', content: 'Done.' }),
      ],
      [],
    );
    expect(items.map((i) => i.kind)).toEqual(['user', 'tools', 'assistant']);
    const tools = items[1];
    expect(tools?.kind === 'tools' && tools.runs.map((r) => [r.name, r.state])).toEqual([
      ['list_goals', 'ok'],
      ['get_goal', 'error'],
      ['get_stats', 'running'],
    ]);
  });

  it('shows quick replies only under the newest message and attaches the proposal', () => {
    const proposal = { id: 'p1', status: 'pending' } as AiProposalRecord;
    const items = buildTranscript(
      [
        message({ role: 'assistant', content: 'First?\nQUICK_REPLIES: a | b' }),
        message({ role: 'user', content: 'a' }),
        message({
          role: 'assistant',
          content: 'Plan ready\nQUICK_REPLIES: ok | no',
          proposalId: 'p1',
        }),
      ],
      [proposal],
    );
    const assistants = items.filter((i) => i.kind === 'assistant');
    expect(assistants.map((i) => i.kind === 'assistant' && i.quickReplies)).toEqual([
      [],
      ['ok', 'no'],
    ]);
    expect(assistants[0]?.kind === 'assistant' && assistants[0].text).toBe('First?');
    expect(assistants[1]?.kind === 'assistant' && assistants[1].proposal).toBe(proposal);
  });

  it('reads provider switch notes and ignores unknown ones', () => {
    const items = buildTranscript(
      [
        message({
          role: 'system_note',
          content: JSON.stringify({
            kind: 'switch',
            from: 'Gemini',
            to: 'Groq',
            reason: 'rate_limited',
          }),
        }),
        message({ role: 'system_note', content: 'whatever' }),
      ],
      [],
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: 'switch',
        from: 'Gemini',
        to: 'Groq',
        reason: 'rate_limited',
      }),
    ]);
  });

  it('detects failed tool answers', () => {
    expect(toolFailed('{"ok":false,"error":"x"}')).toBe(true);
    expect(toolFailed('{"ok":true}')).toBe(false);
    expect(toolFailed('[]')).toBe(false);
  });
});
