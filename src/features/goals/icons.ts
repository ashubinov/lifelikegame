import {
  BookOpen,
  Briefcase,
  Camera,
  Code,
  Coffee,
  Dumbbell,
  Flag,
  GraduationCap,
  HeartPulse,
  House,
  Leaf,
  Lightbulb,
  Music,
  Plane,
  Rocket,
  Star,
  Target,
  Trophy,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

/** The icons a goal or area can wear (lucide names, as stored in `icon`). */
export const GOAL_ICONS: Readonly<Record<string, LucideIcon>> = {
  target: Target,
  flag: Flag,
  rocket: Rocket,
  trophy: Trophy,
  star: Star,
  'heart-pulse': HeartPulse,
  dumbbell: Dumbbell,
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  'book-open': BookOpen,
  wallet: Wallet,
  users: Users,
  lightbulb: Lightbulb,
  code: Code,
  music: Music,
  camera: Camera,
  plane: Plane,
  house: House,
  leaf: Leaf,
  coffee: Coffee,
};

export const GOAL_ICON_NAMES: readonly string[] = Object.keys(GOAL_ICONS);

/** What a goal or area wears when it has no (or an unknown) icon. */
export const FALLBACK_ICON: LucideIcon = Target;
