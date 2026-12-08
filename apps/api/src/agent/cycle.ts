// One notice cycle (PRD 4.6.1-2): detect events from the engine tables, record each once with its canonical document,
// then, only when the notices_onchain switch is on and a poster exists, post queued notices up to the daily cap.
// Exactly one transaction per notice (KP22): only notices with id >= fromId are sent (no back-fill), the intent is in the
// database before the send and the txid right after it, and open intents are reconciled with the chain's Notice logs
// (matched by uri) before anything new is sent.
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { detect, snapshotOf, type NoticeEvent } from "./detect.js";
import { clearIntent, openIntents, recordIntent, recordSent } from "./sends.js";
import { insertNotice, markPosted, meta, noticeById, postedOnDay, queuedNotices, saveSnapshot, setMeta, snapshot, tokensNow } from "./store.js";

/** Chain side of the agent. The viem implementation lives in post.ts; tests pass a fake. */
export interface NoticePoster {
  /** Chain the notices go to (84532 Base Sepolia, 8453 Base). */
  chainId: number;
  isListed(token: Hex): Promise<boolean>;
  list(token: Hex, symbol: string): Promise<Hex>;
  /** Sends PegangAgent.post with the builder-code suffix; `onSent` gets the txid as soon as the node accepts it, then
   * waits for one confirmation and returns tx and on-chain id. */
  post(token: Hex, kind: number, dataHash: Hex, uri: string, onSent: (txHash: Hex) => void): Promise<{ txHash: Hex; id: bigint }>;
  /** Current chain head; stored with each intent so a later search reads only the blocks after it. */
  head(): Promise<bigint>;
  /** The Notice log for (token, kind) whose uri equals `uri`, read from `fromBlock` (less a margin; the deploy block when
   * null) to the head in pages the RPC accepts; null when there is none. Throws when the logs cannot be read. */
  findNotice(token: Hex, kind: number, uri: string, fromBlock: bigint | null): Promise<{ txHash: Hex; id: bigint } | null>;
  /** pending = known to the node, not mined; missing = unknown to the node (dropped or never sent). */
  txState(txHash: Hex): Promise<"pending" | "success" | "failed" | "missing">;
  /** True when the attester balance covers fewer than `notices` posts at the current gas price. */
  lowFunds(notices: number): Promise<boolean>;
}

export interface NoticeSettings {
  onchain: boolean;
  perDay: number;
  attesterMinNotices: number;
  /** Public base URL; a notice URI is `${publicUrl}/n/<id>.json`. */
  publicUrl: string;
  /** Lowest local notice id that may go on chain (config: noticesOnchainFromId); older notices are never sent. */
  fromId: number;
  /** An intent with no matching log is dropped (and the notice sent again) only after this many seconds without a mined tx. */
  reconcileGraceS: number;
}

export type NoticeWarn = "daily_cap" | "attester_low";

export interface NoticeCycleResult {
  seeded: number;
  events: NoticeEvent[];
  recorded: number[];
  posted: number[];
  /** Notices found on chain from an earlier intent and marked posted without a new transaction. */
  reconciled: number[];
  /** Intents still waiting (tx pending, or within the grace period); their notices are not sent this cycle. */
  waiting: number[];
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
  const res: NoticeCycleResult = { seeded: 0, events: [], recorded: [], posted: [], reconciled: [], waiting: [], queued: 0, warns: [] };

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
    await reconcile(db, poster, s, nowS, iso, res);
    const waiting = new Set(res.waiting);
    const queue = queuedNotices(db).filter((n) => n.id >= s.fromId && !waiting.has(n.id));
    // Waiting intents may still land today, so they count against the daily cap.
    const budget = Math.max(0, s.perDay - postedOnDay(db, day) - res.waiting.length);
    for (const n of queue.slice(0, budget)) {
      if (n.kind !== 6 && !(await poster.isListed(n.token))) await poster.list(n.token, n.symbol);
      const uri = `${s.publicUrl}/n/${n.id}.json`;
      recordIntent(db, n.id, poster.chainId, uri, iso, await poster.head());
      const r = await poster.post(n.token, n.kind, n.dataHash, uri, (h) => recordSent(db, n.id, h));
      markPosted(db, n.id, r.txHash, r.id.toString(), iso, poster.chainId);
      res.posted.push(n.id);
    }
    res.queued = queue.length - res.posted.length;
    if (res.queued > 0 && res.posted.length === budget) warnOnce(db, "daily_cap", day, res.warns);
    if (await poster.lowFunds(s.attesterMinNotices)) warnOnce(db, "attester_low", day, res.warns);
  }
  return res;
}

/** Settles every open intent before new sends (a log read that fails throws, so nothing new is sent this cycle): a matching Notice log marks the notice posted; a failed tx, or no tx and no
 * log after the grace period, drops the intent so the notice is sent again; anything else waits for a later cycle. */
async function reconcile(db: Db, poster: NoticePoster, s: NoticeSettings, nowS: number, iso: string, res: NoticeCycleResult): Promise<void> {
  for (const i of openIntents(db)) {
    const n = noticeById(db, i.noticeId);
    if (!n) continue;
    const found = await poster.findNotice(n.token, n.kind, i.uri, i.fromBlock);
    if (found) {
      markPosted(db, n.id, found.txHash, found.id.toString(), iso, i.chainId);
      res.reconciled.push(n.id);
      continue;
    }
    const old = nowS - Math.floor(Date.parse(i.intentAt) / 1000) >= s.reconcileGraceS;
    const state = i.txHash ? await poster.txState(i.txHash) : "missing";
    if (state === "failed" || (state === "missing" && old)) clearIntent(db, n.id);
    else res.waiting.push(n.id);
  }
}
