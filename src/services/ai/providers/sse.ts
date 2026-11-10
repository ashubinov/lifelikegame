/**
 * Server-sent events: turns a response body into the `data:` payloads of its events.
 * Handles CRLF, comment lines, multi-line data and events split across network chunks.
 */

/**
 * Yields each event's data text. The `[DONE]` sentinel is passed through for the caller.
 * `onEvent` fires for every event that carries data — not for comment lines: OpenRouter sends
 * `: OPENROUTER PROCESSING` while a request waits upstream, and that must not look like progress.
 */
export async function* sseData(
  body: ReadableStream<Uint8Array>,
  onEvent?: () => void,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n?/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const data = eventData(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (data !== null) {
          onEvent?.();
          yield data;
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    const last = eventData(buffer.replace(/\r\n?/g, '\n'));
    if (last !== null) {
      onEvent?.();
      yield last;
    }
  } finally {
    reader.releaseLock();
  }
}

/** The joined `data:` lines of one event, or `null` when it has none (comments, `event:` only). */
function eventData(block: string): string | null {
  const lines: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''));
  }
  return lines.length > 0 ? lines.join('\n') : null;
}
