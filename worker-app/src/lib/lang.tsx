import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { KEYS, load, save } from './storage';

/** Which words worker screens show: Hindi, English, or both side by side (the default). */
export type Lang = 'both' | 'en' | 'hi';

export const LANG_OPTIONS: { value: Lang; label: string }[] = [
  { value: 'hi', label: 'हिन्दी' },
  { value: 'en', label: 'English' },
  { value: 'both', label: 'दोनों · Both' },
];

let current: Lang = 'both';

/** The language picked on this phone (read by `bi` while screens draw). */
export function getLang(): Lang {
  return current;
}

/** Set the language for the next draw (LangProvider does this; tests may too). */
export function setCurrentLang(lang: Lang): void {
  current = lang;
}

/**
 * One worker label in the phone's language: "Save", "सेव करें" or, set to
 * Both, Hindi first: "सेव करें · Save" (Gagan, Dec 2026: workers read
 * Hindi, so Hindi is the big line; English stays for whoever helps them).
 */
export function bi(en: string, hi: string): string {
  if (current === 'en') return en;
  if (current === 'hi') return hi;
  return `${hi} · ${en}`;
}

/** The main and the second line of a two-part label (big tiles, headings): Hindi big, English small under it. */
export function biParts(en: string, hi?: string): { main: string; second?: string } {
  if (!hi || current === 'en') return { main: en };
  if (current === 'hi') return { main: hi };
  return { main: hi, second: en };
}

/**
 * A crop's name on a tile: Hindi first by default (Gagan, Dec 2026: "for
 * crop, default language should be Hindi"), English small under it. A phone
 * set to English shows English only; a crop with no Hindi name shows English.
 * `owner` screens (English only otherwise) still get the Hindi name first.
 */
export function cropParts(en: string, hi?: string | null, owner = false): { main: string; second?: string } {
  if (!hi || (!owner && current === 'en')) return { main: en };
  if (!owner && current === 'hi') return { main: hi };
  return { main: hi, second: en };
}

interface LangState {
  lang: Lang;
  setLang: (lang: Lang) => Promise<void>;
}

const LangContext = createContext<LangState>({ lang: 'both', setLang: async () => undefined });

/**
 * Keeps the phone's language. Components that draw `bi(...)` labels call
 * `useLang()` so they draw again when it changes (the chooser sits on the
 * name and home screens, so nothing else is on screen then).
 */
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);

  useEffect(() => {
    void load<Lang>(KEYS.lang).then((saved) => {
      if (saved === 'en' || saved === 'hi' || saved === 'both') {
        current = saved;
        setLangState(saved);
      }
    });
  }, []);

  const setLang = useCallback(async (next: Lang) => {
    current = next;
    setLangState(next);
    await save(KEYS.lang, next);
  }, []);

  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangState {
  return useContext(LangContext);
}
