import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { SUPPORTED_LANGUAGES, TRANSLATIONS, type LanguageCode } from '../i18n/translations';

interface LanguageContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (text: string) => string;
}

const STORAGE_KEY = 'mystudio_language';

const LanguageContext = createContext<LanguageContextValue>({
  language: 'en',
  setLanguage: () => {},
  t: (text: string) => text,
});

function getInitialLanguage(): LanguageCode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as LanguageCode | null;
    if (saved && SUPPORTED_LANGUAGES.some(l => l.code === saved)) {
      return saved;
    }
  } catch {}
  return 'en';
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<LanguageCode>(getInitialLanguage);

  const setLanguage = useCallback((nextLang: LanguageCode) => {
    setLanguageState(nextLang);
    try {
      localStorage.setItem(STORAGE_KEY, nextLang);
    } catch {}
    window.electronAPI?.savePersistedSession?.({ language: nextLang }).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.electronAPI?.getPersistedSession?.().then((session) => {
      if (cancelled || !session) return;
      if (session.language && SUPPORTED_LANGUAGES.some(l => l.code === session.language)) {
        const hasLocal = Boolean(localStorage.getItem(STORAGE_KEY));
        if (!hasLocal) {
          localStorage.setItem(STORAGE_KEY, session.language);
          setLanguageState(session.language as LanguageCode);
        }
      } else {
        const localLang = localStorage.getItem(STORAGE_KEY);
        if (localLang) {
          window.electronAPI?.savePersistedSession?.({ language: localLang }).catch(() => {});
        }
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback(
    (text: string): string => {
      if (!text || language === 'en') return text;
      const entry = TRANSLATIONS[text];
      if (!entry) return text;
      return entry[language] || text;
    },
    [language]
  );

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
