import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  LayoutDashboard,
  ListChecks,
  Network,
  NotebookText,
  Repeat,
  Settings,
  Sparkles,
  Target,
  Trophy,
  User,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import type { NavItemId } from '@/domain/nav';

/** Route path of every main screen. The dashboard owns `/`. */
export const NAV_PATHS = {
  dashboard: '/',
  today: '/today',
  goals: '/goals',
  habits: '/habits',
  calendar: '/calendar',
  skills: '/skills',
  achievements: '/achievements',
  notes: '/notes',
  graph: '/graph',
  stats: '/stats',
  journal: '/journal',
  ai: '/ai',
  profile: '/profile',
  settings: '/settings',
} as const satisfies Record<NavItemId, string>;

export const NAV_ICONS: Record<NavItemId, LucideIcon> = {
  dashboard: LayoutDashboard,
  today: ListChecks,
  goals: Target,
  habits: Repeat,
  calendar: CalendarDays,
  skills: Network,
  achievements: Trophy,
  notes: NotebookText,
  graph: Waypoints,
  stats: ChartColumn,
  journal: BookOpen,
  ai: Sparkles,
  profile: User,
  settings: Settings,
};

/** The nav id for a pathname, e.g. `/goals/abc` → `goals`. Unknown paths → `undefined`. */
export function navIdForPath(pathname: string): NavItemId | undefined {
  if (pathname === '/') return 'dashboard';
  const first = pathname.split('/')[1];
  return (Object.keys(NAV_PATHS) as NavItemId[]).find((id) => id !== 'dashboard' && id === first);
}

/** Icon stroke width used across the app (design system §10). */
export const ICON_STROKE = 1.75;
