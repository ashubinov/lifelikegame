/**
 * Design tokens (docs/03-design-system.md §2).
 *
 * Every token is a CSS custom property on `:root` (`--bg`, `--accent`, …). A theme is a
 * JSON object that supplies values for them; missing tokens inherit from the base theme
 * of the theme's mode.
 */
import { z } from 'zod';

export const TOKEN_KEYS = [
  // Surfaces
  'bg',
  'bg-elevated',
  'bg-overlay',
  'bg-sunken',
  'bg-hover',
  'bg-active',
  // Borders
  'border',
  'border-strong',
  'ring',
  // Text
  'text',
  'text-muted',
  'text-faint',
  'text-on-accent',
  // Accent
  'accent',
  'accent-hover',
  'accent-soft',
  'accent-glow',
  // Status
  'success',
  'warning',
  'danger',
  'info',
  'success-soft',
  'warning-soft',
  'danger-soft',
  'info-soft',
  // Rarity
  'rarity-common',
  'rarity-uncommon',
  'rarity-rare',
  'rarity-epic',
  'rarity-legendary',
  // XP
  'xp-bar-from',
  'xp-bar-to',
  'xp-glow',
  // Graph
  'graph-node-note',
  'graph-node-daily',
  'graph-node-goal',
  'graph-node-skill',
  'graph-node-task',
  'graph-node-tag',
  'graph-node-attachment',
  'graph-edge',
  'graph-label',
  // Shape
  'radius-sm',
  'radius-md',
  'radius-lg',
  'radius-xl',
  // Elevation
  'shadow-sm',
  'shadow-md',
  'shadow-lg',
  // Glass
  'glass-opacity',
  'glass-blur',
  // Type
  'font-sans',
  'font-mono',
  'font-size-base',
  'line-height',
  // Density
  'space-unit',
  // Motion
  'motion-fast',
  'motion-base',
  'motion-slow',
  'ease',
] as const;

export type TokenKey = (typeof TOKEN_KEYS)[number];
export type ThemeTokens = Record<TokenKey, string>;

const tokenValue = z
  .string()
  .min(1)
  // Keep token values inert: they end up inside a CSS custom property.
  .refine((value) => !/[;{}<>]/.test(value) && !/url\(|@import/i.test(value), {
    message: 'Token value contains forbidden characters',
  });

export const themeTokensSchema = z.strictObject(
  Object.fromEntries(TOKEN_KEYS.map((key) => [key, tokenValue])) as Record<
    TokenKey,
    typeof tokenValue
  >,
);

export const themeModeSchema = z.enum(['dark', 'light']);
export type ThemeMode = z.infer<typeof themeModeSchema>;

export const themeDefinitionSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(64),
  mode: themeModeSchema,
  /** Partial: omitted tokens inherit from the base theme of `mode`. */
  tokens: themeTokensSchema.partial(),
});

export type ThemeDefinition = z.infer<typeof themeDefinitionSchema>;
