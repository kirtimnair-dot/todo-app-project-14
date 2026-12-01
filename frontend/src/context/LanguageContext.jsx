import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import mr from '../i18n/mr.json';

const STORAGE_KEY = 'app_language';
const DEFAULT_LANGUAGE = 'en';
export const SUPPORTED_LANGUAGES = ['en', 'hi', 'mr'];

const TRANSLATIONS = {
  en,
  hi,
  mr,
};

function isSupportedLanguage(lang) {
  return typeof lang === 'string' && SUPPORTED_LANGUAGES.includes(lang);
}

function getInitialLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isSupportedLanguage(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_LANGUAGE;
}

function getNestedValue(obj, keyPath) {
  if (!obj || typeof keyPath !== 'string') return undefined;
  const segments = keyPath.split('.');
  let current = obj;
  for (const segment of segments) {
    if (current && typeof current === 'object' && segment in current) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

function interpolate(template, params) {
  if (!params || typeof params !== 'object') return template;
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, token) => {
    if (Object.prototype.hasOwnProperty.call(params, token) && params[token] !== undefined && params[token] !== null) {
      return String(params[token]);
    }
    return match;
  });
}

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => getInitialLanguage());

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((nextLang) => {
    if (!isSupportedLanguage(nextLang)) {
      return;
    }
    setLanguageState(nextLang);
    try {
      localStorage.setItem(STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage quota errors
    }
    document.documentElement.lang = nextLang;
  }, []);

  const t = useCallback(
    (key, params) => {
      const activeDict = TRANSLATIONS[language] || TRANSLATIONS.en;
      const localized = getNestedValue(activeDict, key);

      if (typeof localized === 'string' && localized.trim() !== '') {
        return interpolate(localized, params);
      }

      const fallback = getNestedValue(TRANSLATIONS.en, key);
      if (typeof fallback === 'string' && fallback.trim() !== '') {
        return interpolate(fallback, params);
      }

      return key;
    },
    [language]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      t,
      supportedLanguages: SUPPORTED_LANGUAGES,
    }),
    [language, setLanguage, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
