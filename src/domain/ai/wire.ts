/**
 * How proposal arguments travel to and from models (docs/ai/tools-and-proposals.md).
 */

/**
 * The name the model sees for every `title` field. Gemini (also behind OpenAI-compatible proxies)
 * drops a property called `title` from function schemas — it is a JSON Schema keyword — so the
 * model never learned the field existed and every create_* call failed with "title: expected
 * string". `runTool` maps the wire name back, and a plain `title` is still accepted.
 */
export const WIRE_TITLE_KEY = 'titleText';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Renames `title` properties (and their `required` entries) throughout a JSON schema. */
export function renameSchemaTitles(node: unknown): unknown {
  if (Array.isArray(node)) return node.map((child) => renameSchemaTitles(child));
  if (!isRecord(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) out[key] = renameSchemaTitles(value);
  const properties = out.properties;
  if (isRecord(properties) && 'title' in properties && !(WIRE_TITLE_KEY in properties)) {
    const renamed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(properties)) {
      renamed[key === 'title' ? WIRE_TITLE_KEY : key] = value;
    }
    out.properties = renamed;
    if (Array.isArray(out.required)) {
      out.required = (out.required as unknown[]).map((name) =>
        name === 'title' ? WIRE_TITLE_KEY : name,
      );
    }
  }
  return out;
}

/** Turns the wire name back into `title` in the model's arguments (a sent `title` wins). */
export function restoreTitles(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((child) => restoreTitles(child));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === WIRE_TITLE_KEY) continue;
    out[key] = restoreTitles(child);
  }
  if (WIRE_TITLE_KEY in value && !('title' in value)) out.title = value[WIRE_TITLE_KEY];
  return out;
}
