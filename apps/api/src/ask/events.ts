// token_events for Tanya Pegang: the token's multiplier changes from the engine plus its latest agent notices.
// Each change carries a plain sentence about its log check (config/i18n token texts), never internal field or column
// names, so an answer cannot repeat them (P17).
import { hasNoticeTables, noticesForToken } from "../agent/store.js";
import { loadMessages } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { tokenDetail, type ChangeView } from "../web/read.js";

interface LogTexts {
  verified: string;
  unverified: string;
  announcedAt: string;
}

const texts = (): LogTexts => (loadMessages("en") as { token: LogTexts }).token;

/** One sentence: matched (and where a scheduled change was announced) or read on its block without a matching log. */
export function logSentence(c: ChangeView, t: LogTexts = texts()): string {
  if (!c.logVerified) return t.unverified.replace("{block}", c.block);
  return c.announcedBlock && c.announcedBlock !== c.block ? `${t.verified} ${t.announcedAt} ${c.announcedBlock}` : t.verified;
}

export function tokenEvents(db: Db, symbol: string, nowS: number, noticeLimit: number) {
  const t = tokenDetail(db, symbol, nowS);
  if (!t) return null;
  const notices = hasNoticeTables(db)
    ? noticesForToken(db, t.address as Hex, noticeLimit).map((n) => ({ id: n.id, kind: n.kind, createdAt: n.createdAt, body: n.body }))
    : [];
  const lt = texts();
  const changes = t.changes.map((c) => ({ block: c.block, timestamp: c.timestamp, before: c.before, after: c.after, kind: c.kind, check: logSentence(c, lt) }));
  return { symbol: t.symbol, address: t.address, pending: t.pending, changes, notices };
}
