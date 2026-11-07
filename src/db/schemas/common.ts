import { z } from 'zod';

/** SQLite stores booleans as 0/1. */
export const bool01 = z.union([z.literal(0), z.literal(1)]).transform((value) => value === 1);

/** ISO-8601 UTC timestamp text, e.g. `2026-11-07T12:00:00.000Z`. */
export const isoTimestamp = z.iso.datetime({ offset: false });

/** A TEXT column holding JSON, parsed and then validated with `schema`. */
export function jsonColumn<S extends z.ZodType>(
  schema: S,
): z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<unknown, string>>, S> {
  return z
    .string()
    .transform((text, ctx): unknown => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Column does not contain valid JSON' });
        return z.NEVER;
      }
    })
    .pipe(schema);
}

/** Serializes a value for a JSON column after validating it. */
export function toJsonColumn(schema: z.ZodType, value: unknown): string {
  return JSON.stringify(schema.parse(value));
}
