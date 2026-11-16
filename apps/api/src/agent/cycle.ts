// One notice cycle (PRD 4.6.1-2): detect events from the engine tables, record each once with its canonical document,
// then, only when the notices_onchain switch is on and a poster exists, post queued notices up to the daily cap.
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { detect, snapshotOf, type NoticeEvent } from "./detect.js";
import { insertNotice, markPosted, meta, postedOnDay, queuedNotices, saveSnapshot, setMeta, snapshot, tokensNow } from "./store.js";

/** Chain side of the agent. The viem implementation lives in post.ts; tests pass a fake. */
export interface NoticePoster {
  isListed(token: Hex): Promise<boolean>;
  list(token: Hex, symbol: string): Promise<Hex>;
  /** Sends PegangAgent.post with the builder-code suffix, waits for one confirmation, returns tx and on-chain id. */
  post(token: Hex, kind: number, dataHash: Hex, uri: string): Promise<{ txHash: Hex; id: bigint }>;
  /** True when the attester balance covers fewer than `notices` posts at the current gas price. */
  lowFunds(notices: number): Promise<boolean>;
}

export interface NoticeSettings {
  onchain: boolean;
  perDay: number;
  attesterMinNotices: number;
  /** Public base URL; a notice URI is `${publicUrl}/n/<id>.json`. */
  publicUrl: string;
}

export type NoticeWarn = "daily_cap" | "attester_low";

export interface NoticeCycleResult {
  seeded: number;
  events: NoticeEvent[];
  recorded: number[];
  posted: number[];
  queued: number;
  warns: NoticeWarn[];
}

/** One warn of each reason per UTC day. */
function warnOnce(db: Db, reason: NoticeWarn, day: string, warns: NoticeWarn[]): void {
  const key = `warn_${reason}`;
  if (meta(db, key) === day) return;
  setMeta(db, key, day);
  warns.push(reason);
}

export async function noticeCycle(db: Db, s: NoticeSettings, now: Date, poster: NoticePoster | null): Promise<NoticeCycleResult> {
  const nowS = Math.floor(now.getTime() / 1000);
  const iso = now.toISOString();
  const day = iso.slice(0, 10);
  const current = tokensNow(db);
  const res: NoticeCycleResult = { seeded: 0, events: [], recorded: [], posted: [], queued: 0, warns: [] };

  if (meta(db, "seeded_at") === null) {
    // First run: what exists today is the baseline, not news.
    db.transaction(() => {
      for (const t of current) saveSnapshot(db, snapshotOf(t, nowS));
      setMeta(db, "seeded_at", iso);
    })();
    res.seeded = current.length;
    return res;
  }

  const status = s.onchain ? "queued" : "offchain";
  db.transaction(() => {
    for (const t of current) {
      const prev = snapshot(db, t.token);
      const events = detect(prev, t, nowS);
      for (const e of events) {
        const id = insertNotice(db, e, status, iso);
        if (id !== null) res.recorded.push(id);
      }
      res.events.push(...events);
      saveSnapshot(db, snapshotOf(t, nowS, prev?.lastChangeBlock ?? "0", prev === null || prev.isNew));
    }
  })();

  if (s.onchain && poster) {
    const queue = queuedNotices(db);
    const budget = Math.max(0, s.perDay - postedOnDay(db, day));
    for (const n of queue.slice(0, budget)) {
      if (n.kind !== 6 && !(await poster.isListed(n.token))) await poster.list(n.token, n.symbol);
      const r = await poster.post(n.token, n.kind, n.dataHash, `${s.publicUrl}/n/${n.id}.json`);
      markPosted(db, n.id, r.txHash, r.id.toString(), new Date().toISOString());
      res.posted.push(n.id);
    }
    res.queued = queue.length - res.posted.length;
    if (res.queued > 0 && res.posted.length === budget) warnOnce(db, "daily_cap", day, res.warns);
    if (await poster.lowFunds(s.attesterMinNotices)) warnOnce(db, "attester_low", day, res.warns);
  }
  return res;
}
