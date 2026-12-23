import { useEffect, useState } from 'react';

/**
 * Parent app languages (docs/I18N.md). The English text is the key, so a string without a
 * translation shows in English. Staff screens stay in English.
 */
export type Lang = 'en' | 'hi' | 'or';
export type Dictionary = Record<string, string>;

/** Each language in its own script, so people can find theirs. */
export const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', or: 'ଓଡ଼ିଆ' };

const loaders: Record<Exclude<Lang, 'en'>, () => Promise<{ default: Dictionary }>> = {
  hi: () => import('./i18n/hi'),
  or: () => import('./i18n/or'),
};

let current: Lang = 'en';
let dict: Dictionary = {};

export function setLanguage(lang: Lang, dictionary: Dictionary) {
  current = lang;
  dict = dictionary;
  document.documentElement.lang = lang;
}

/** The text in the chosen language. `{name}` in the text is filled from `vars`. */
export function t(text: string, vars?: Record<string, string | number>): string {
  const out = dict[text] ?? text;
  return vars
    ? out.replace(/\{(\w+)\}/g, (whole, k: string) => (k in vars ? String(vars[k]) : whole))
    : out;
}

export const language = () => current;

const CHOSEN = 'usms.lang';
const isLang = (v: unknown): v is Lang => v === 'en' || v === 'hi' || v === 'or';

/**
 * The language last chosen on this phone or computer, for the sign-in page before anyone has
 * signed in; null when nobody chose one here. Not private: it is only a language.
 */
export function chosenLanguage(): Lang | null {
  try {
    const v = localStorage.getItem(CHOSEN);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

export function rememberLanguage(lang: Lang) {
  try {
    localStorage.setItem(CHOSEN, lang);
  } catch {
    // Private browsing without storage: the choice lasts until the page closes.
  }
}

/** For `Intl` (use `dateFormat` in lib/dates.ts for dates): Indian formats in the chosen language, always with 0–9 digits. */
export const intlLocale = () => (current === 'en' ? 'en-IN' : `${current}-IN-u-nu-latn`);

/**
 * Loads the language and says which one is showing. Use the result as a `key` so everything
 * below is drawn again in it. If it can't be loaded, the app stays as it is.
 */
export function useLanguage(lang: Lang): Lang {
  const [shown, setShown] = useState<Lang>(current);
  useEffect(() => {
    let stale = false;
    const show = (dictionary: Dictionary) => {
      if (stale) return;
      setLanguage(lang, dictionary);
      setShown(lang);
    };
    if (lang === 'en') show({});
    else
      loaders[lang]().then(
        (m) => show(m.default),
        () => undefined,
      );
    return () => {
      stale = true;
    };
  }, [lang]);
  return shown;
}
