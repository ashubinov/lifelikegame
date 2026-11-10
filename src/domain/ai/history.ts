/**
 * Conversation history hygiene (docs/ai/providers.md "Token estimation"): make the stored messages
 * safe to re-send to any provider, and cut the oldest turns when they do not fit the window.
 */
import type { ChatMessage } from './chat';
import { estimateTokens } from './text';

/**
 * Removes what providers reject: an assistant message whose tool calls were never answered (the app
 * was closed mid-turn) and tool messages without their call.
 */
export function sanitizeHistory(messages: readonly ChatMessage[]): ChatMessage[] {
  const result: ChatMessage[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (!message) continue;
    if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
      const wanted = new Set(message.toolCalls.map((call) => call.id));
      const answers: ChatMessage[] = [];
      let j = i + 1;
      while (j < messages.length && messages[j]?.role === 'tool') {
        const answer = messages[j];
        if (answer?.toolCallId && wanted.has(answer.toolCallId)) answers.push(answer);
        j += 1;
      }
      if (answers.length === wanted.size) {
        result.push(message, ...answers);
      }
      i = j - 1;
    } else if (message.role === 'tool') {
      // A tool message that did not follow its assistant message: drop it.
    } else {
      result.push(message);
    }
  }
  return result;
}

export function messageTokens(message: ChatMessage): number {
  const calls = (message.toolCalls ?? []).reduce(
    (sum, call) => sum + estimateTokens(call.name) + estimateTokens(call.arguments),
    0,
  );
  return estimateTokens(message.content) + calls + 4;
}

export interface FittedHistory {
  kept: ChatMessage[];
  /** The older messages that did not fit (oldest first). */
  dropped: ChatMessage[];
}

/**
 * Keeps the newest messages that fit `budget` tokens. The last user message and everything after it
 * always stay, and the kept part never starts with a tool message or in the middle of a tool round.
 */
export function fitHistory(messages: readonly ChatMessage[], budget: number): FittedHistory {
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') {
      lastUser = i;
      break;
    }
  }
  let start = messages.length;
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message) continue;
    const cost = messageTokens(message);
    if (used + cost > budget && i < lastUser) break;
    used += cost;
    start = i;
  }
  // Start on a user message: a tool round or an assistant answer alone would be confusing.
  while (start < messages.length && start < lastUser && messages[start]?.role !== 'user')
    start += 1;
  return { kept: messages.slice(start), dropped: messages.slice(0, start) };
}
