// What the notice agent has recorded so far (PRD 4.6.2, PH 5 #4): counts for /api/stats and /v1/stats, and the one notice
// the home page shows as agent proof. All values come from the engine database; the API only reads.
import type { Db } from "../engine/db.js";
import { hasNoticeTables, noticeById } from "../agent/store.js";
import type { ProofNotice, RecordedCounts } from "./stats-types.js";

export type { ProofNotice, RecordedCounts };

export function recordedCounts(db: Db): RecordedCounts {
  const d = db.prepare("SELECT count(*) AS n FROM multiplier_changes WHERE kind = 'distribution'").get() as { n: number };
  if (!hasNoticeTables(db)) return { notices: 0, noticesOnchain: 0, noticesSince: null, distributions: d.n };
  const r = db
    .prepare("SELECT count(*) AS n, sum(status = 'posted') AS posted, min(created_at) AS since FROM notices")
    .get() as { n: number; posted: number | null; since: string | null };
  return { notices: r.n, noticesOnchain: r.posted ?? 0, noticesSince: r.since, distributions: d.n };
}

/** The configured proof notice, or null when it does not exist or is not a scheduled multiplier change with a time. */
export function proofNotice(db: Db, id: number | null | undefined): ProofNotice | null {
  if (!id || !hasNoticeTables(db)) return null;
  const n = noticeById(db, id);
  if (!n) return null;
  const doc = JSON.parse(n.body) as Record<string, string | null | undefined>;
  const effectiveAt = Number(doc.effectiveAt);
  const recordedS = Math.floor(Date.parse(n.createdAt) / 1000);
  if (!Number.isFinite(effectiveAt) || effectiveAt <= 0 || !Number.isFinite(recordedS) || !doc.before || !doc.after || !doc.block) return null;
  return {
    id: n.id,
    symbol: n.symbol,
    kind: n.kind,
    block: doc.block,
    before: doc.before,
    after: doc.after,
    recordedAt: n.createdAt,
    effectiveAt,
    leadS: effectiveAt - recordedS,
  };
}
