import { loadMessages } from "../config.js";
import type { OgText } from "./og.js";

/** Open Graph text in English, the default language (crawlers send no language choice). */
export const ogText = (): OgText => (loadMessages("en") as { og: OgText }).og;
