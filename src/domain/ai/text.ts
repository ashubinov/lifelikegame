/**
 * Small pure text helpers of the AI feature: the token estimate, cleaning model output, quick-reply
 * chips and the JSON envelope used when no provider supports tools (docs/ai/providers.md,
 * docs/ai/prompts.md "Output robustness").
 */
import { z } from 'zod';

/** Mixed Russian/English text averages about 3.5 characters per token. */
export const CHARS_PER_TOKEN = 3.5;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** Removes `<think>…</think>` reasoning blocks (also an unfinished one at the end of a stream). */
export function stripReasoning(text: string): string {
  return text
    .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
    .replace(/<think(?:ing)?>[\s\S]*$/i, '')
    .replace(/^\s+/, '');
}

const QUICK_REPLIES_LINE = /^\s*QUICK_REPLIES:\s*(.+?)\s*$/im;
export const MAX_QUICK_REPLIES = 6;

export interface ParsedReply {
  /** The reply without the `QUICK_REPLIES:` line. */
  text: string;
  quickReplies: string[];
}

/** Splits the final `QUICK_REPLIES: a | b | c` line off a reply. */
export function parseQuickReplies(content: string): ParsedReply {
  const match = QUICK_REPLIES_LINE.exec(content);
  if (!match) return { text: content, quickReplies: [] };
  const replies = (match[1] ?? '')
    .split('|')
    .map((part) =>
      part
        .trim()
        .replace(/^["“«]|["”»]$/g, '')
        .trim(),
    )
    .filter((part) => part.length > 0 && part.length <= 80)
    .slice(0, MAX_QUICK_REPLIES);
  const text = content.replace(QUICK_REPLIES_LINE, '').trimEnd();
  return { text, quickReplies: replies };
}

/** A JSON object found inside free text, with the span it occupied (a fence included). */
export interface FoundJson {
  value: unknown;
  start: number;
  end: number;
}

/**
 * The first balanced JSON object in a text (models like to wrap JSON in prose or code fences).
 * Returns the parsed value and where it sits, or `undefined` when there is none.
 */
export function findJsonObject(text: string): FoundJson | undefined {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const sources: { source: string; offset: number; spanStart: number; spanEnd: number }[] = [];
  if (fence?.[1] !== undefined) {
    const offset = fence.index + fence[0].indexOf(fence[1]);
    sources.push({
      source: fence[1],
      offset,
      spanStart: fence.index,
      spanEnd: fence.index + fence[0].length,
    });
  }
  sources.push({ source: text, offset: 0, spanStart: -1, spanEnd: -1 });
  for (const { source, offset, spanStart, spanEnd } of sources) {
    const start = source.indexOf('{');
    if (start < 0) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < source.length; i += 1) {
      const char = source[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            const value = JSON.parse(source.slice(start, i + 1)) as unknown;
            return spanStart >= 0
              ? { value, start: spanStart, end: spanEnd }
              : { value, start: offset + start, end: offset + i + 1 };
          } catch {
            break;
          }
        }
      }
    }
  }
  return undefined;
}

/** Like `findJsonObject`, for callers that only want the value. */
export function extractJsonObject(text: string): unknown {
  return findJsonObject(text)?.value;
}

/** The reply shape of JSON mode: `{ "reply": string, "proposal": operation[] | null }`. */
export const jsonModeEnvelope = z.object({
  reply: z.string().default(''),
  proposal: z.array(z.unknown()).nullish(),
});
export type JsonModeEnvelope = z.infer<typeof jsonModeEnvelope>;

/** A short conversation title from the first user message. */
export function titleFromMessage(text: string, max = 48): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= max) return oneLine;
  const cut = oneLine.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
