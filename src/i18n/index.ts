import { create } from 'zustand';
import { fr } from './locales/fr';
import { it } from './locales/it';
import { en } from './locales/en';

export type Language = 'fr' | 'it' | 'en';

export interface LanguageOption {
  code: Language;
  label: string;
  shortLabel: string;
  locale: string;
  flag: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'fr', label: 'Français', shortLabel: 'FR', locale: 'fr-FR', flag: '🇫🇷' },
  { code: 'it', label: 'Italiano', shortLabel: 'IT', locale: 'it-IT', flag: '🇮🇹' },
  { code: 'en', label: 'English', shortLabel: 'EN', locale: 'en-US', flag: '🇬🇧' },
];

const STORAGE_KEY = 'freebox_dashboard_lang';

export type TranslationDict = Record<string, string>;

const dictionaries: Record<Language, TranslationDict> = {
  fr,
  it,
  en,
};

function detectInitialLanguage(): Language {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'fr' || saved === 'it' || saved === 'en') {
      return saved;
    }
    const browserLang = (window.navigator.language || '').toLowerCase();
    if (browserLang.startsWith('it')) return 'it';
    if (browserLang.startsWith('en')) return 'en';
    if (browserLang.startsWith('fr')) return 'fr';
  }
  return 'fr';
}

function applyHtmlLang(lang: Language) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
}

export function getLocaleForLanguage(lang: Language): string {
  const option = SUPPORTED_LANGUAGES.find((l) => l.code === lang);
  return option ? option.locale : 'fr-FR';
}

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const val = vars[key];
    return val !== undefined ? String(val) : `{${key}}`;
  });
}

interface I18nState {
  language: Language;
  locale: string;
  setLanguage: (lang: Language) => void;
}

const initialLanguage = detectInitialLanguage();
applyHtmlLang(initialLanguage);

export const useI18nStore = create<I18nState>((set) => ({
  language: initialLanguage,
  locale: getLocaleForLanguage(initialLanguage),
  setLanguage: (lang: Language) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, lang);
    }
    applyHtmlLang(lang);
    set({ language: lang, locale: getLocaleForLanguage(lang) });
  },
}));

/**
 * Non-reactive translation helper for stores, utils, and callbacks.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const lang = useI18nStore.getState().language;
  const dict = dictionaries[lang];
  const fallback = dictionaries.fr[key] ?? key;
  return interpolate(dict[key] ?? fallback, vars);
}

/**
 * Non-reactive locale getter (e.g. 'fr-FR', 'it-IT', 'en-US').
 */
export function getLocale(): string {
  return useI18nStore.getState().locale;
}

/**
 * React hook for reactive translations.
 */
export function useTranslation() {
  const language = useI18nStore((state) => state.language);
  const locale = useI18nStore((state) => state.locale);
  const setLanguage = useI18nStore((state) => state.setLanguage);

  const translate = (key: string, vars?: Record<string, string | number>): string => {
    const dict = dictionaries[language];
    const fallback = dictionaries.fr[key] ?? key;
    return interpolate(dict[key] ?? fallback, vars);
  };

  return {
    t: translate,
    language,
    locale,
    setLanguage,
    languages: SUPPORTED_LANGUAGES,
  };
}
