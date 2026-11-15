import en from "../../../config/i18n/en.json";
import ms from "../../../config/i18n/ms.json";

export type Lang = "en" | "ms";
type Messages = typeof en;

const MESSAGES: Record<Lang, Messages> = { en, ms };
const STORE_KEY = "pegang.lang";
/** Number and date locale per UI language. */
export const LOCALE: Record<Lang, string> = { en: "en-GB", ms: "ms-MY" };

export function messages(lang: Lang): Messages {
  return MESSAGES[lang];
}

/** Fills `{name}` slots in a message. */
export function fill(text: string, vars: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** `?lang=` wins, then the saved choice, then the browser language. */
export function initialLang(): Lang {
  const q = new URLSearchParams(window.location.search).get("lang");
  if (q === "en" || q === "ms") return q;
  try {
    const saved = window.localStorage.getItem(STORE_KEY);
    if (saved === "en" || saved === "ms") return saved;
  } catch {
    /* storage blocked: fall through */
  }
  return navigator.language.toLowerCase().startsWith("ms") ? "ms" : "en";
}

export function saveLang(lang: Lang): void {
  try {
    window.localStorage.setItem(STORE_KEY, lang);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
  document.documentElement.lang = lang;
}
