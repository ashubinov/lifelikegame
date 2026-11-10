/**
 * Turns the stored messages of a conversation into what the chat shows: user and assistant
 * bubbles, one compact block per tool round, and small notes. Pure, so it is easy to test.
 */
import { parseQuickReplies } from '@/domain/ai/text';
import type { AiMessageRecord, AiProposalRecord } from '@/domain/ai/types';

export interface ToolRun {
  id: string;
  name: string;
  /** The JSON the model sent. */
  args: string;
  state: 'running' | 'ok' | 'error';
  /** The JSON the tool answered (shortened). */
  result: string | null;
}

export type TranscriptItem =
  | { kind: 'user'; key: string; message: AiMessageRecord }
  | {
      kind: 'assistant';
      key: string;
      message: AiMessageRecord;
      text: string;
      quickReplies: string[];
      proposal: AiProposalRecord | null;
    }
  | { kind: 'tools'; key: string; runs: ToolRun[] }
  | { kind: 'switch'; key: string; from: string; to: string; reason: string };

const RESULT_PREVIEW_CHARS = 1500;

/** Did the tool answer with `{"ok":false,…}`? */
export function toolFailed(content: string): boolean {
  return /^\s*\{\s*"ok"\s*:\s*false/.test(content);
}

export function buildTranscript(
  messages: readonly AiMessageRecord[],
  proposals: readonly AiProposalRecord[],
): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const byProposal = new Map(proposals.map((proposal) => [proposal.id, proposal]));
  const results = new Map<string, AiMessageRecord>();
  for (const message of messages) {
    if (message.role === 'tool' && message.toolCallId) results.set(message.toolCallId, message);
  }
  const lastIndex = messages.length - 1;

  messages.forEach((message, index) => {
    switch (message.role) {
      case 'user':
        items.push({ kind: 'user', key: message.id, message });
        break;
      case 'assistant': {
        if (message.toolCalls && message.toolCalls.length > 0) {
          const runs: ToolRun[] = message.toolCalls.map((call) => {
            const result = results.get(call.id);
            return {
              id: call.id,
              name: call.name,
              args: call.arguments,
              state: !result ? 'running' : toolFailed(result.content) ? 'error' : 'ok',
              result: result ? result.content.slice(0, RESULT_PREVIEW_CHARS) : null,
            };
          });
          // Rounds that follow each other share one block.
          const previous = items.at(-1);
          if (previous?.kind === 'tools') previous.runs.push(...runs);
          else items.push({ kind: 'tools', key: message.id, runs });
          // Text the model wrote next to its tool calls is still shown.
          if (message.content.trim() !== '') {
            items.push({
              kind: 'assistant',
              key: `${message.id}-text`,
              message,
              text: message.content,
              quickReplies: [],
              proposal: null,
            });
          }
          break;
        }
        const parsed = parseQuickReplies(message.content);
        items.push({
          kind: 'assistant',
          key: message.id,
          message,
          text: parsed.text,
          // Chips only make sense under the newest message of the conversation.
          quickReplies: index === lastIndex ? parsed.quickReplies : [],
          proposal: message.proposalId ? (byProposal.get(message.proposalId) ?? null) : null,
        });
        break;
      }
      case 'system_note': {
        try {
          const note = JSON.parse(message.content) as {
            kind?: string;
            from?: string;
            to?: string;
            reason?: string;
          };
          if (note.kind === 'switch' && note.from && note.to) {
            items.push({
              kind: 'switch',
              key: message.id,
              from: note.from,
              to: note.to,
              reason: note.reason ?? '',
            });
          }
        } catch {
          // an unknown note: nothing to show
        }
        break;
      }
      case 'tool':
        break;
    }
  });
  return items;
}
