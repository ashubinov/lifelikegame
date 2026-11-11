import enAchievements from './locales/en/achievements.json';
import enAi from './locales/en/ai.json';
import enCalendar from './locales/en/calendar.json';
import enCommon from './locales/en/common.json';
import enDashboard from './locales/en/dashboard.json';
import enFocus from './locales/en/focus.json';
import enGamification from './locales/en/gamification.json';
import enGoals from './locales/en/goals.json';
import enHabits from './locales/en/habits.json';
import enJournal from './locales/en/journal.json';
import enNav from './locales/en/nav.json';
import enNotes from './locales/en/notes.json';
import enProfile from './locales/en/profile.json';
import enSettings from './locales/en/settings.json';
import enShell from './locales/en/shell.json';
import enSkills from './locales/en/skills.json';
import enStats from './locales/en/stats.json';
import enTasks from './locales/en/tasks.json';
import ruAchievements from './locales/ru/achievements.json';
import ruAi from './locales/ru/ai.json';
import ruCalendar from './locales/ru/calendar.json';
import ruCommon from './locales/ru/common.json';
import ruDashboard from './locales/ru/dashboard.json';
import ruFocus from './locales/ru/focus.json';
import ruGamification from './locales/ru/gamification.json';
import ruGoals from './locales/ru/goals.json';
import ruHabits from './locales/ru/habits.json';
import ruJournal from './locales/ru/journal.json';
import ruNav from './locales/ru/nav.json';
import ruNotes from './locales/ru/notes.json';
import ruProfile from './locales/ru/profile.json';
import ruSettings from './locales/ru/settings.json';
import ruShell from './locales/ru/shell.json';
import ruSkills from './locales/ru/skills.json';
import ruStats from './locales/ru/stats.json';
import ruTasks from './locales/ru/tasks.json';

/** `ru` is the complete locale; `en` mirrors it (a test enforces identical key sets). */
export const resources = {
  ru: {
    achievements: ruAchievements,
    ai: ruAi,
    calendar: ruCalendar,
    common: ruCommon,
    dashboard: ruDashboard,
    focus: ruFocus,
    gamification: ruGamification,
    goals: ruGoals,
    habits: ruHabits,
    journal: ruJournal,
    nav: ruNav,
    notes: ruNotes,
    profile: ruProfile,
    settings: ruSettings,
    shell: ruShell,
    skills: ruSkills,
    stats: ruStats,
    tasks: ruTasks,
  },
  en: {
    achievements: enAchievements,
    ai: enAi,
    calendar: enCalendar,
    common: enCommon,
    dashboard: enDashboard,
    focus: enFocus,
    gamification: enGamification,
    goals: enGoals,
    habits: enHabits,
    journal: enJournal,
    nav: enNav,
    notes: enNotes,
    profile: enProfile,
    settings: enSettings,
    shell: enShell,
    skills: enSkills,
    stats: enStats,
    tasks: enTasks,
  },
} as const;

export const LANGUAGES = ['ru', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'ru';

export const NAMESPACES = [
  'achievements',
  'ai',
  'calendar',
  'common',
  'dashboard',
  'focus',
  'gamification',
  'goals',
  'habits',
  'journal',
  'nav',
  'notes',
  'profile',
  'settings',
  'shell',
  'skills',
  'stats',
  'tasks',
] as const;
export type Namespace = (typeof NAMESPACES)[number];
