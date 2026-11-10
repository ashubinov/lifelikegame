/**
 * The icon names the app can draw (`lucide` names). Proposals may name any icon; anything outside
 * these lists falls back to a default, as docs/ai/tools-and-proposals.md requires.
 */
import { ACHIEVEMENT_ICON_NAMES } from '@/features/achievements/icons';
import { SKILL_ICON_NAMES } from '@/features/skills/icons';

export const skillIconNames: readonly string[] = SKILL_ICON_NAMES;
export const achievementIconNames: readonly string[] = ACHIEVEMENT_ICON_NAMES;
