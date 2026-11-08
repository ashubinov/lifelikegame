import enCommon from './locales/en/common.json';
import enGamification from './locales/en/gamification.json';
import enGoals from './locales/en/goals.json';
import enNav from './locales/en/nav.json';
import enSettings from './locales/en/settings.json';
import enShell from './locales/en/shell.json';
import enTasks from './locales/en/tasks.json';
import ruCommon from './locales/ru/common.json';
import ruGamification from './locales/ru/gamification.json';
import ruGoals from './locales/ru/goals.json';
import ruNav from './locales/ru/nav.json';
import ruSettings from './locales/ru/settings.json';
import ruShell from './locales/ru/shell.json';
import ruTasks from './locales/ru/tasks.json';

/** `ru` is the complete locale; `en` mirrors it (a test enforces identical key sets). */
export const resources = {
  ru: {
    common: ruCommon,
    gamification: ruGamification,
    goals: ruGoals,
    nav: ruNav,
    settings: ruSettings,
    shell: ruShell,
    tasks: ruTasks,
  },
  en: {
    common: enCommon,
    gamification: enGamification,
    goals: enGoals,
    nav: enNav,
    settings: enSettings,
    shell: enShell,
    tasks: enTasks,
  },
} as const;

export const LANGUAGES = ['ru', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'ru';

export const NAMESPACES = [
  'common',
  'gamification',
  'goals',
  'nav',
  'settings',
  'shell',
  'tasks',
] as const;
export type Namespace = (typeof NAMESPACES)[number];
