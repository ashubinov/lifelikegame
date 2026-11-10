import type { ChatChunk, ChatResult, ToolCall } from '@/domain/ai/chat';

/** Joins streamed chunks (text deltas, tool-call fragments, usage) into one result. */
export class ChatAccumulator {
  content = '';
  private readonly calls = new Map<number, { id: string; name: string; arguments: string }>();
  private tokensIn: number | null = null;
  private tokensOut: number | null = null;
  private finishReason: string | null = null;

  push(chunk: ChatChunk): void {
    switch (chunk.type) {
      case 'text':
        this.content += chunk.delta;
        break;
      case 'tool_call': {
        const call = this.calls.get(chunk.index) ?? { id: '', name: '', arguments: '' };
        if (chunk.id) call.id = chunk.id;
        if (chunk.name) call.name = chunk.name;
        if (chunk.argumentsDelta) call.arguments += chunk.argumentsDelta;
        this.calls.set(chunk.index, call);
        break;
      }
      case 'usage':
        this.tokensIn = chunk.tokensIn;
        this.tokensOut = chunk.tokensOut;
        break;
      case 'finish':
        this.finishReason = chunk.reason;
        break;
    }
  }

  get hasToolCalls(): boolean {
    return this.calls.size > 0;
  }

  result(): ChatResult {
    const toolCalls: ToolCall[] = [...this.calls.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, call]) => call.name !== '')
      .map(([index, call]) => ({
        id: call.id || `call_${String(index)}`,
        name: call.name,
        arguments: call.arguments.trim() === '' ? '{}' : call.arguments,
      }));
    return {
      content: this.content,
      toolCalls,
      tokensIn: this.tokensIn,
      tokensOut: this.tokensOut,
      finishReason: this.finishReason,
    };
  }
}

/** Reads a whole stream. `onChunk` sees every chunk as it arrives. */
export async function collectChat(
  stream: AsyncIterable<ChatChunk>,
  onChunk?: (chunk: ChatChunk, accumulator: ChatAccumulator) => void,
): Promise<ChatResult> {
  const accumulator = new ChatAccumulator();
  for await (const chunk of stream) {
    accumulator.push(chunk);
    onChunk?.(chunk, accumulator);
  }
  return accumulator.result();
}
