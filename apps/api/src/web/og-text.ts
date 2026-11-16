import { loadMessages } from "../config.js";
import type { NoticeText } from "./notices.js";
import type { OgText } from "./og.js";

/** Open Graph text in English, the default language (crawlers send no language choice). */
export const ogText = (): OgText => (loadMessages("en") as { og: OgText }).og;

/** Notice feed text in English (feeds and documents are read by machines first). */
export const noticeText = (): NoticeText => (loadMessages("en") as { notices: NoticeText }).notices;
