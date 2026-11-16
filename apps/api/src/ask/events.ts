// token_events for Tanya Pegang: the token's multiplier changes from the engine plus its latest agent notices.
import { hasNoticeTables, noticesForToken } from "../agent/store.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { tokenDetail } from "../web/read.js";

export function tokenEvents(db: Db, symbol: string, nowS: number, noticeLimit: number) {
  const t = tokenDetail(db, symbol, nowS);
  if (!t) return null;
  const notices = hasNoticeTables(db)
    ? noticesForToken(db, t.address as Hex, noticeLimit).map((n) => ({ id: n.id, kind: n.kind, createdAt: n.createdAt, body: n.body }))
    : [];
  return { symbol: t.symbol, address: t.address, pending: t.pending, changes: t.changes, notices };
}
