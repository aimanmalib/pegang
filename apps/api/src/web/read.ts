// Read models for the web pages (PRD 4.5, 4.8). Pure SQLite reads; every figure carries the block or time it came from.
import { changesFor, type Db } from "../engine/db.js";
import { priceView, type PriceView } from "../engine/prices.js";
import type { Hex } from "../engine/types.js";
import { proofNotice, recordedCounts } from "./record.js";
import type { SepoliaStats, Stats, UsageSummary } from "./stats-types.js";

export type { Stats };

export interface TokenSummary {
  address: Hex;
  symbol: string;
  name: string;
  /** Current multiplier (1e18 scale, decimal text) and the block it was read at. */
  multiplier: string | null;
  readBlock: string | null;
  readAt: string | null;
  distributions: number;
  ratioChanges: number;
  price: PriceView;
}

export interface ChangeView {
  block: string;
  timestamp: number;
  before: string;
  after: string;
  kind: "distribution" | "ratio";
  logVerified: boolean;
  /** Block of the matching UIMultiplierUpdated log; earlier than `block` for a scheduled change, null when none matched. */
  announcedBlock: string | null;
}

export interface TokenDetail extends TokenSummary {
  createdBlock: string | null;
  firstMintDate: string | null;
  pausedFeatures: string | null;
  pending: { newMultiplier: string; effectiveAt: number } | null;
  changes: ChangeView[];
}

interface Row {
  address: Hex;
  symbol: string;
  name: string;
  first_mint_date: string | null;
  paused_features: string | null;
  multiplier: string | null;
  new_ui_multiplier: string | null;
  effective_at: string | null;
  read_block: string | null;
  read_at: string | null;
  created_block: string | null;
}

const SELECT = `SELECT t.address, t.symbol, t.name, t.first_mint_date, t.paused_features, s.multiplier, s.new_ui_multiplier,
  s.effective_at, s.read_block, s.read_at, s.created_block
  FROM tokens t LEFT JOIN token_state s ON s.address = t.address WHERE t.monitored = 1`;

function changes(db: Db, address: Hex): ChangeView[] {
  return changesFor(db, address).map((c) => ({
    block: c.block.toString(),
    timestamp: c.timestamp,
    before: c.before.toString(),
    after: c.after.toString(),
    kind: c.kind,
    logVerified: c.logVerified,
    announcedBlock: c.announcedBlock == null ? null : c.announcedBlock.toString(),
  }));
}

function summary(db: Db, r: Row, list: ChangeView[]): TokenSummary {
  return {
    address: r.address,
    symbol: r.symbol,
    name: r.name,
    multiplier: r.multiplier,
    readBlock: r.read_block,
    readAt: r.read_at,
    distributions: list.filter((c) => c.kind === "distribution").length,
    ratioChanges: list.filter((c) => c.kind === "ratio").length,
    price: priceView(db, r.address),
  };
}

export function tokenList(db: Db): TokenSummary[] {
  const rows = db.prepare(`${SELECT} ORDER BY t.symbol`).all() as Row[];
  return rows.map((r) => summary(db, r, changes(db, r.address)));
}

/** Lookup by symbol or 0x address, both case-insensitive; returns null for an unknown token. */
export function tokenDetail(db: Db, symbolOrAddress: string, nowS: number): TokenDetail | null {
  const column = /^0x[0-9a-fA-F]{40}$/.test(symbolOrAddress) ? "t.address" : "t.symbol";
  const r = db.prepare(`${SELECT} AND lower(${column}) = lower(?)`).get(symbolOrAddress) as Row | undefined;
  if (!r) return null;
  const list = changes(db, r.address);
  const effectiveAt = r.effective_at === null ? null : Number(r.effective_at);
  const pending =
    r.new_ui_multiplier !== null && effectiveAt !== null && effectiveAt > nowS && r.new_ui_multiplier !== r.multiplier
      ? { newMultiplier: r.new_ui_multiplier, effectiveAt }
      : null;
  return {
    ...summary(db, r, list),
    createdBlock: r.created_block,
    firstMintDate: r.first_mint_date,
    pausedFeatures: r.paused_features,
    pending,
    changes: list,
  };
}

/** Symbols keyed by lower-case address, for labelling wallet positions. */
export function symbolMap(db: Db): Record<string, { symbol: string; name: string }> {
  const rows = db.prepare("SELECT address, symbol, name FROM tokens").all() as { address: string; symbol: string; name: string }[];
  return Object.fromEntries(rows.map((r) => [r.address.toLowerCase(), { symbol: r.symbol, name: r.name }]));
}

export interface FeedItem extends ChangeView {
  symbol: string;
  address: Hex;
}

/** Off-chain feed: the latest multiplier changes across all monitored tokens, newest first. */
export function feed(db: Db, limit: number): FeedItem[] {
  const rows = db
    .prepare(
      `SELECT c.*, t.symbol, m.announced_block FROM multiplier_changes c JOIN tokens t ON t.address = c.address
       LEFT JOIN change_log_match m ON m.address = c.address AND m.block = c.block
       ORDER BY c.timestamp DESC LIMIT ?`,
    )
    .all(limit) as { address: Hex; symbol: string; block: string; timestamp: number; before: string; after: string; kind: ChangeView["kind"]; log_verified: number; announced_block: string | null }[];
  return rows.map((r) => ({
    address: r.address,
    symbol: r.symbol,
    block: r.block,
    timestamp: r.timestamp,
    before: r.before,
    after: r.after,
    kind: r.kind,
    logVerified: r.log_verified === 1,
    announcedBlock: r.announced_block ?? null,
  }));
}

/** Monitored tokens whose one-time history is not read yet: a wallet lookup cannot show them until it is. */
export function pendingHistory(db: Db): number {
  const sql = "SELECT count(*) AS n FROM tokens t WHERE t.monitored = 1 AND NOT EXISTS (SELECT 1 FROM token_state s WHERE s.address = t.address)";
  return (db.prepare(sql).get() as { n: number }).n;
}

export function stats(db: Db, proofId?: number | null, usage: UsageSummary | null = null, sepolia: SepoliaStats | null = null): Stats {
  const rec = recordedCounts(db);
  const one = <T>(sql: string) => db.prepare(sql).get() as T;
  const kinds = db.prepare("SELECT kind, count(*) AS n FROM multiplier_changes GROUP BY kind").all() as { kind: string; n: number }[];
  const n = (k: string) => kinds.find((x) => x.kind === k)?.n ?? 0;
  return {
    tokensMonitored: one<{ n: number }>("SELECT count(*) AS n FROM tokens WHERE monitored = 1").n,
    tokensWithHistory: one<{ n: number }>("SELECT count(*) AS n FROM token_state").n,
    distributions: n("distribution"),
    ratioChanges: n("ratio"),
    latestBlock: one<{ b: string | null }>("SELECT max(CAST(read_block AS INTEGER)) AS b FROM token_state").b?.toString() ?? null,
    passHolders: null,
    notices: rec.notices,
    noticesOnchain: rec.noticesOnchain,
    noticesSince: rec.noticesSince,
    proof: proofNotice(db, proofId),
    usage,
    sepolia,
  };
}
