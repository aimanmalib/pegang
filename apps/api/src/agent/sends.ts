// Send journal for onchain notices (SP4b, KP22): the intent is written before a transaction is sent and the txid as soon
// as the node accepts it, so a restart can reconcile with the chain (Notice logs matched by uri) instead of posting twice.
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS notice_sends (
  notice_id INTEGER PRIMARY KEY,
  chain_id INTEGER NOT NULL,
  uri TEXT NOT NULL,
  intent_at TEXT NOT NULL,
  tx_hash TEXT
);
`;

export interface SendIntent {
  noticeId: number;
  chainId: number;
  uri: string;
  intentAt: string;
  txHash: Hex | null;
}

export function openSendTable(db: Db): void {
  db.exec(SCHEMA);
}

export function recordIntent(db: Db, noticeId: number, chainId: number, uri: string, at: string): void {
  db.prepare("INSERT INTO notice_sends (notice_id, chain_id, uri, intent_at) VALUES (?, ?, ?, ?)").run(noticeId, chainId, uri, at);
}

export function recordSent(db: Db, noticeId: number, txHash: Hex): void {
  db.prepare("UPDATE notice_sends SET tx_hash = ? WHERE notice_id = ?").run(txHash, noticeId);
}

/** Drops the intent after the chain shows the transaction failed or never arrived, so the notice may be sent again. */
export function clearIntent(db: Db, noticeId: number): void {
  db.prepare("DELETE FROM notice_sends WHERE notice_id = ?").run(noticeId);
}

/** Intents whose notice is not marked posted yet (a crash or error between send and save). */
export function openIntents(db: Db): SendIntent[] {
  const rows = db
    .prepare(
      `SELECT s.notice_id, s.chain_id, s.uri, s.intent_at, s.tx_hash FROM notice_sends s JOIN notices n ON n.id = s.notice_id
       WHERE n.status <> 'posted' ORDER BY s.notice_id`,
    )
    .all() as { notice_id: number; chain_id: number; uri: string; intent_at: string; tx_hash: Hex | null }[];
  return rows.map((r) => ({ noticeId: r.notice_id, chainId: r.chain_id, uri: r.uri, intentAt: r.intent_at, txHash: r.tx_hash }));
}
