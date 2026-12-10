// Notice tables in the engine database (the agent process is the only writer; the API reads).
import type { Db } from "../engine/db.js";
import { changesFor } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import type { NoticeEvent, TokenNow, TokenSnapshot } from "./detect.js";
import { noticeDoc } from "./notice.js";
import { openSendTable } from "./sends.js";

export type NoticeStatus = "offchain" | "queued" | "posted";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notice_snapshot (token TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL,
  kind INTEGER NOT NULL,
  ref TEXT NOT NULL,
  symbol TEXT NOT NULL,
  body TEXT NOT NULL,
  data_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('offchain', 'queued', 'posted')),
  tx_hash TEXT,
  onchain_id TEXT,
  posted_at TEXT,
  UNIQUE (token, kind, ref)
);
`;

export function openNoticeTables(db: Db): void {
  db.exec(SCHEMA);
  openSendTable(db);
  // Added for Base Sepolia (SP4b): the chain a posted notice is on. ADD COLUMN keeps every row (no table rebuild).
  const cols = db.prepare("PRAGMA table_info(notices)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "chain_id")) db.exec("ALTER TABLE notices ADD COLUMN chain_id INTEGER");
}

export function meta(db: Db, key: string): string | null {
  const r = db.prepare("SELECT value FROM agent_meta WHERE key = ?").get(key) as { value: string } | undefined;
  return r ? r.value : null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare("INSERT INTO agent_meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function snapshot(db: Db, token: Hex): TokenSnapshot | null {
  const r = db.prepare("SELECT data FROM notice_snapshot WHERE token = ?").get(token.toLowerCase()) as { data: string } | undefined;
  return r ? (JSON.parse(r.data) as TokenSnapshot) : null;
}

export function saveSnapshot(db: Db, s: TokenSnapshot): void {
  db.prepare("INSERT INTO notice_snapshot VALUES (?, ?) ON CONFLICT(token) DO UPDATE SET data = excluded.data").run(s.token.toLowerCase(), JSON.stringify(s));
}

/** Monitored tokens with their chain reading (null fields before the engine read them) and recorded changes. */
export function tokensNow(db: Db): TokenNow[] {
  const rows = db
    .prepare(
      `SELECT t.address, t.symbol, t.paused_features, t.synced_at, s.created_block, s.multiplier, s.new_ui_multiplier,
              s.effective_at, s.read_block, s.read_at
       FROM tokens t LEFT JOIN token_state s ON s.address = t.address
       WHERE t.monitored = 1 ORDER BY t.address`,
    )
    .all() as {
    address: Hex;
    symbol: string;
    paused_features: string | null;
    synced_at: string;
    created_block: string | null;
    multiplier: string | null;
    new_ui_multiplier: string | null;
    effective_at: string | null;
    read_block: string | null;
    read_at: string | null;
  }[];
  return rows.map((r) => ({
    token: r.address,
    symbol: r.symbol,
    createdBlock: r.created_block,
    multiplier: r.multiplier,
    newUIMultiplier: r.new_ui_multiplier,
    effectiveAt: r.effective_at,
    readBlock: r.read_block,
    readAt: r.read_at,
    pausedFeatures: r.paused_features,
    syncedAt: r.synced_at,
    changes: changesFor(db, r.address),
  }));
}

/** Inserts the notice unless (token, kind, ref) exists. Returns the new local id, or null for a duplicate. */
export function insertNotice(db: Db, e: NoticeEvent, status: NoticeStatus, createdAt: string): number | null {
  const doc = noticeDoc(e);
  const r = db
    .prepare(
      `INSERT OR IGNORE INTO notices (token, kind, ref, symbol, body, data_hash, created_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(e.token.toLowerCase(), e.kind, e.ref, e.symbol, doc.body, doc.dataHash, createdAt, status);
  return r.changes === 1 ? Number(r.lastInsertRowid) : null;
}

export interface NoticeRow {
  id: number;
  token: Hex;
  kind: number;
  ref: string;
  symbol: string;
  body: string;
  dataHash: Hex;
  createdAt: string;
  status: NoticeStatus;
  txHash: Hex | null;
  onchainId: string | null;
  postedAt: string | null;
  /** Chain of the onchain notice (8453 Base, 84532 Base Sepolia); null when not posted or posted before the column existed. */
  chainId: number | null;
}

interface RawRow {
  id: number;
  token: Hex;
  kind: number;
  ref: string;
  symbol: string;
  body: string;
  data_hash: Hex;
  created_at: string;
  status: NoticeStatus;
  tx_hash: Hex | null;
  onchain_id: string | null;
  posted_at: string | null;
  chain_id?: number | null;
}

const toRow = (r: RawRow): NoticeRow => ({
  id: r.id,
  token: r.token,
  kind: r.kind,
  ref: r.ref,
  symbol: r.symbol,
  body: r.body,
  dataHash: r.data_hash,
  createdAt: r.created_at,
  status: r.status,
  txHash: r.tx_hash,
  onchainId: r.onchain_id,
  postedAt: r.posted_at,
  chainId: r.chain_id ?? null,
});

export function noticeById(db: Db, id: number): NoticeRow | null {
  const r = db.prepare("SELECT * FROM notices WHERE id = ?").get(id) as RawRow | undefined;
  return r ? toRow(r) : null;
}

export function latestNotices(db: Db, limit: number): NoticeRow[] {
  return (db.prepare("SELECT * FROM notices ORDER BY id DESC LIMIT ?").all(limit) as RawRow[]).map(toRow);
}

/** The latest notices whose kind is (inside = true) or is not (inside = false) in `kinds`, newest first (/feed grouping). */
export function noticesByKinds(db: Db, kinds: number[], inside: boolean, limit: number): NoticeRow[] {
  const list = kinds.length ? kinds : [-1];
  const sql = `SELECT * FROM notices WHERE kind ${inside ? "IN" : "NOT IN"} (${list.map(() => "?").join(", ")}) ORDER BY id DESC LIMIT ?`;
  return (db.prepare(sql).all(...list, limit) as RawRow[]).map(toRow);
}

/** Notices with id greater than `since`, oldest first, at most `limit` (GET /v1/notices?since=<id>). */
export function noticesSince(db: Db, since: number, limit: number): NoticeRow[] {
  return (db.prepare("SELECT * FROM notices WHERE id > ? ORDER BY id LIMIT ?").all(since, limit) as RawRow[]).map(toRow);
}

/** The latest notices for one token, newest first (club page /c/<symbol>). */
export function noticesForToken(db: Db, token: Hex, limit: number): NoticeRow[] {
  return (db.prepare("SELECT * FROM notices WHERE token = ? ORDER BY id DESC LIMIT ?").all(token.toLowerCase(), limit) as RawRow[]).map(toRow);
}

/** The latest notices for any of `tokens`, newest first (per wallet feed /w/<address>/feed.*). No tokens = no notices. */
export function noticesForTokens(db: Db, tokens: string[], limit: number): NoticeRow[] {
  const list = [...new Set(tokens.map((t) => t.toLowerCase()))];
  if (list.length === 0) return [];
  const sql = `SELECT * FROM notices WHERE token IN (${list.map(() => "?").join(", ")}) ORDER BY id DESC LIMIT ?`;
  return (db.prepare(sql).all(...list, limit) as RawRow[]).map(toRow);
}

export function queuedNotices(db: Db): NoticeRow[] {
  return (db.prepare("SELECT * FROM notices WHERE status = 'queued' ORDER BY id").all() as RawRow[]).map(toRow);
}

/** Notices posted on chain during the UTC day of `dayIso` (YYYY-MM-DD). */
export function postedOnDay(db: Db, dayIso: string): number {
  const r = db.prepare("SELECT COUNT(*) AS n FROM notices WHERE status = 'posted' AND substr(posted_at, 1, 10) = ?").get(dayIso) as { n: number };
  return r.n;
}

export function markPosted(db: Db, id: number, txHash: Hex, onchainId: string, postedAt: string, chainId: number | null = null): void {
  db.prepare("UPDATE notices SET status = 'posted', tx_hash = ?, onchain_id = ?, posted_at = ?, chain_id = ? WHERE id = ?").run(txHash, onchainId, postedAt, chainId, id);
}

/** True when the notice tables exist (the API may start before the agent created them). */
export function hasNoticeTables(db: Db): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notices'").get() !== undefined;
}
