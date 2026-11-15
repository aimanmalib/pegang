import en from "../../../config/i18n/en.json";
import ms from "../../../config/i18n/ms.json";

export type Lang = "en" | "ms";
type Messages = typeof en;

const MESSAGES: Record<Lang, Messages> = { en, ms };

export function messages(lang: Lang): Messages {
  return MESSAGES[lang];
}
