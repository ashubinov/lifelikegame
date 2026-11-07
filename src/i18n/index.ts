import i18next, { type i18n as I18nInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LANGUAGE, NAMESPACES, resources, type Language } from './resources';

export { DEFAULT_LANGUAGE, LANGUAGES, type Language, type Namespace } from './resources';

/**
 * Creates an i18next instance. Russian is the complete locale and the fallback, so a
 * missing English string degrades to Russian rather than to a raw key.
 */
export async function createI18n(
  language: Language,
  options: { react?: boolean } = {},
): Promise<I18nInstance> {
  const instance = i18next.createInstance();
  if (options.react) instance.use(initReactI18next);
  await instance.init({
    resources,
    lng: language,
    fallbackLng: DEFAULT_LANGUAGE,
    ns: [...NAMESPACES],
    defaultNS: 'common',
    interpolation: { escapeValue: false }, // React escapes already
    returnNull: false,
  });
  return instance;
}

/** The app-wide instance, set by `initI18n` during bootstrap. */
let appInstance: I18nInstance | undefined;

export async function initI18n(language: Language): Promise<I18nInstance> {
  appInstance = await createI18n(language, { react: true });
  document.documentElement.lang = language;
  return appInstance;
}

export function getI18n(): I18nInstance {
  if (!appInstance) throw new Error('i18n is not initialised yet');
  return appInstance;
}

/** Switches the UI language and the document's `lang` attribute. */
export async function setLanguage(language: Language): Promise<void> {
  await getI18n().changeLanguage(language);
  document.documentElement.lang = language;
}
