import enCommon from './locales/en/common.json';
import enNav from './locales/en/nav.json';
import enSettings from './locales/en/settings.json';
import enShell from './locales/en/shell.json';
import ruCommon from './locales/ru/common.json';
import ruNav from './locales/ru/nav.json';
import ruSettings from './locales/ru/settings.json';
import ruShell from './locales/ru/shell.json';

/** `ru` is the complete locale; `en` mirrors it (a test enforces identical key sets). */
export const resources = {
  ru: { common: ruCommon, nav: ruNav, settings: ruSettings, shell: ruShell },
  en: { common: enCommon, nav: enNav, settings: enSettings, shell: enShell },
} as const;

export const LANGUAGES = ['ru', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'ru';

export const NAMESPACES = ['common', 'nav', 'settings', 'shell'] as const;
export type Namespace = (typeof NAMESPACES)[number];
