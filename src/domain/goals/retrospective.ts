/**
 * The short retrospective written when a goal is completed (docs/features/goals.md
 * "Completing a goal"). Until the vault mirror notes exist (M6) it is kept inside the goal's
 * markdown description, under its own heading — so nothing is lost and the note can pick it up.
 */

const SECTION_PREFIX = '## ';

/**
 * Adds (or replaces) the retrospective section of a description.
 * An empty `text` leaves the description untouched.
 */
export function upsertRetrospective(
  description: string | null,
  text: string,
  heading: string,
): string | null {
  const body = text.trim();
  if (body === '') return description;
  const section = `${SECTION_PREFIX}${heading}\n\n${body}`;
  const current = description ?? '';

  const lines = current.split('\n');
  const start = lines.findIndex((line) => line.trim() === `${SECTION_PREFIX}${heading}`);
  if (start === -1) {
    return current.trim() === '' ? section : `${current.trimEnd()}\n\n${section}`;
  }
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index]?.startsWith(SECTION_PREFIX)) {
      end = index;
      break;
    }
  }
  const before = lines.slice(0, start).join('\n').trimEnd();
  const after = lines.slice(end).join('\n').trimStart();
  return [before, section, after].filter((part) => part !== '').join('\n\n');
}

/** The text of the retrospective section, or `''` when there is none. */
export function readRetrospective(description: string | null, heading: string): string {
  const lines = (description ?? '').split('\n');
  const start = lines.findIndex((line) => line.trim() === `${SECTION_PREFIX}${heading}`);
  if (start === -1) return '';
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith(SECTION_PREFIX)) break;
    body.push(line);
  }
  return body.join('\n').trim();
}
