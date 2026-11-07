import { z } from 'zod';

/** Raw `settings` row. The JSON value is parsed per row in the repo so one corrupt row cannot hide the rest. */
export const settingRowSchema = z.object({
  key: z.string(),
  value: z.string(),
  updated_at: z.string(),
});

export type SettingRow = z.infer<typeof settingRowSchema>;
