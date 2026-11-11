/**
 * Reviews in Markdown (docs/obsidian.md "Daily notes compatibility"). A review is written as one
 * section — `## <heading>` up to the next `#`/`##` heading — so the rest of the note stays the
 * user's: re-saving replaces only that section. The daily review goes into the day's note; the
 * weekly and monthly ones into `Journal/Weekly/YYYY-Www.md` and `Journal/Monthly/YYYY-MM.md`.
 *
 * The database is the source of truth; `parseReviewSection` reads answers back so an edit made in
 * Obsidian can be offered when the review is opened again in the app.
 */

export interface ReviewSectionInput {
  /** Heading text without the hashes, e.g. "Итоги дня". */
  heading: string;
  mood: number | null;
  energy: number | null;
  labels: { mood: string; energy: string; top3: string; ai: string };
  /** Short facts ("Задачи: 5 из 7", "XP: +120"), one list item each. */
  facts: readonly string[];
  answers: readonly { question: string; text: string }[];
  top3: readonly string[];
  aiSummary: string | null;
}

const SECTION_END = /^#{1,2}\s/;

function headingLine(heading: string): string {
  return `## ${heading.trim()}`;
}

/** Normalises line endings to `\n`. */
function lf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

export function renderReviewSection(input: ReviewSectionInput): string {
  const lines: string[] = [headingLine(input.heading), ''];
  const scale: string[] = [];
  if (input.mood !== null) scale.push(`${input.labels.mood}: ${String(input.mood)}/5`);
  if (input.energy !== null) scale.push(`${input.labels.energy}: ${String(input.energy)}/5`);
  if (scale.length > 0) lines.push(`- ${scale.join(' · ')}`);
  for (const fact of input.facts) lines.push(`- ${fact}`);
  if (scale.length > 0 || input.facts.length > 0) lines.push('');

  for (const answer of input.answers) {
    const text = lf(answer.text).trim();
    if (!text) continue;
    lines.push(`### ${answer.question.trim()}`, '', text, '');
  }
  if (input.top3.length > 0) {
    lines.push(`### ${input.labels.top3}`, '');
    for (const item of input.top3) lines.push(`- [ ] ${item.trim()}`);
    lines.push('');
  }
  const ai = input.aiSummary ? lf(input.aiSummary).trim() : '';
  if (ai) lines.push(`### ${input.labels.ai}`, '', ai, '');
  return `${lines.join('\n').trimEnd()}\n`;
}

/** `[start, end)` line indexes of the section with this heading, or `null`. */
function findSection(lines: readonly string[], heading: string): [number, number] | null {
  const target = headingLine(heading);
  const start = lines.findIndex((line) => line.trimEnd() === target);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (SECTION_END.test(lines[i] ?? '')) {
      end = i;
      break;
    }
  }
  return [start, end];
}

/**
 * Replaces the section (or appends it after one blank line when the note has none). Everything
 * outside the section is left byte for byte, apart from line endings being normalised to `\n`.
 */
export function upsertSection(content: string, heading: string, section: string): string {
  const lines = lf(content).split('\n');
  const body = section.endsWith('\n') ? section : `${section}\n`;
  const found = findSection(lines, heading);
  if (!found) {
    const base = lf(content).trimEnd();
    return base.length === 0 ? body : `${base}\n\n${body}`;
  }
  const [start, end] = found;
  const before = lines.slice(0, start).join('\n');
  const after = lines.slice(end).join('\n');
  const head = before.length > 0 ? `${before}\n` : '';
  const tail = after.trim().length > 0 ? `\n${after}` : '';
  return `${head}${body}${tail}`.replace(/\n{3,}/g, '\n\n');
}

/** The raw text of the section, heading included, or `null`. */
export function extractSection(content: string, heading: string): string | null {
  const lines = lf(content).split('\n');
  const found = findSection(lines, heading);
  if (!found) return null;
  return `${lines.slice(found[0], found[1]).join('\n').trimEnd()}\n`;
}

export interface ParsedReviewSection {
  mood: number | null;
  energy: number | null;
  /** Question heading text → answer. */
  answers: Map<string, string>;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Reads a section written by `renderReviewSection` (tolerant of edits made by hand). */
export function parseReviewSection(
  section: string,
  labels: { mood: string; energy: string; top3: string; ai: string },
): ParsedReviewSection {
  const text = lf(section);
  const scaleOf = (label: string): number | null => {
    const match = new RegExp(`${escapeRegExp(label)}\\s*:\\s*([1-5])\\s*/\\s*5`).exec(text);
    return match ? Number(match[1]) : null;
  };
  const answers = new Map<string, string>();
  const parts = text.split(/^###\s+/m).slice(1);
  for (const part of parts) {
    const newline = part.indexOf('\n');
    const question = (newline < 0 ? part : part.slice(0, newline)).trim();
    if (question === labels.top3 || question === labels.ai) continue;
    const body = newline < 0 ? '' : part.slice(newline + 1).trim();
    answers.set(question, body);
  }
  return { mood: scaleOf(labels.mood), energy: scaleOf(labels.energy), answers };
}
