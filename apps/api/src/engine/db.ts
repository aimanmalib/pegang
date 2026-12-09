// SQLite store for the engine. Big integers (multipliers, blocks) are stored as decimal text to keep full precision.
import Database from "better-sqlite3";
import { PRICE_SCHEMA } from "./prices.js";
import { ROTATION_SCHEMA } from "./prices-rotation.js";
import type { Hex, MultiplierChange, TokenReading } from "./types.js";

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tokens (
  address TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  first_mint_date TEXT,
  api_multiplier TEXT,
  nav_price REAL,
  nav_price_updated_at TEXT,
  paused_features TEXT,
  monitored INTEGER NOT NULL,
  synced_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS token_state (
  address TEXT PRIMARY KEY,
  created_block TEXT NOT NULL,
  history_block TEXT NOT NULL,
  multiplier TEXT,
  new_ui_multiplier TEXT,
  effective_at TEXT,
  read_block TEXT,
  read_at TEXT
);
CREATE TABLE IF NOT EXISTS multiplier_changes (
  address TEXT NOT NULL,
  block TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  before TEXT NOT NULL,
  after TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('distribution', 'ratio')),
  log_verified INTEGER NOT NULL,
  PRIMARY KEY (address, block)
);
CREATE TABLE IF NOT EXISTS change_log_match (
  address TEXT NOT NULL,
  block TEXT NOT NULL,
  announced_block TEXT,
  PRIMARY KEY (address, block)
);
`;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec(SCHEMA + PRICE_SCHEMA + ROTATION_SCHEMA);
  // Wallet balances were once cached here (before ADR 0019); none are kept on disk now.
  db.exec("DROP TABLE IF EXISTS balance_archive");
  return db;
}

export interface TokenRow {
  address: Hex;
  symbol: string;
  name: string;
  decimals: number;
  first_mint_date: string | null;
  api_multiplier: string | null;
  nav_price: number | null;
  nav_price_updated_at: string | null;
  paused_features: string | null;
  monitored: 0 | 1;
}

export function upsertTokens(db: Db, rows: TokenRow[], syncedAt: string): void {
  const stmt = db.prepare(`INSERT INTO tokens VALUES (@address, @symbol, @name, @decimals, @first_mint_date, @api_multiplier,
    @nav_price, @nav_price_updated_at, @paused_features, @monitored, @synced_at)
    ON CONFLICT(address) DO UPDATE SET symbol=excluded.symbol, name=excluded.name, decimals=excluded.decimals,
    first_mint_date=excluded.first_mint_date, api_multiplier=excluded.api_multiplier, nav_price=excluded.nav_price,
    nav_price_updated_at=excluded.nav_price_updated_at, paused_features=excluded.paused_features,
    monitored=excluded.monitored, synced_at=excluded.synced_at`);
  db.transaction(() => rows.forEach((r) => stmt.run({ ...r, address: r.address.toLowerCase(), synced_at: syncedAt })))();
}

export function monitoredTokens(db: Db): Hex[] {
  return db
    .prepare("SELECT address FROM tokens WHERE monitored = 1 ORDER BY address")
    .all()
    .map((r) => (r as { address: Hex }).address);
}

export interface TokenState {
  createdBlock: bigint;
  historyBlock: bigint;
  multiplier: bigint | null;
}

export function tokenState(db: Db, address: Hex): TokenState | null {
  const r = db
    .prepare("SELECT created_block, history_block, multiplier FROM token_state WHERE address = ?")
    .get(address.toLowerCase()) as { created_block: string; history_block: string; multiplier: string | null } | undefined;
  if (!r) return null;
  return {
    createdBlock: BigInt(r.created_block),
    historyBlock: BigInt(r.history_block),
    multiplier: r.multiplier === null ? null : BigInt(r.multiplier),
  };
}

export function saveBootstrap(db: Db, address: Hex, createdBlock: bigint, head: bigint, changes: MultiplierChange[]): void {
  db.transaction(() => {
    db.prepare(
      `INSERT INTO token_state (address, created_block, history_block) VALUES (?, ?, ?)
       ON CONFLICT(address) DO UPDATE SET created_block=excluded.created_block, history_block=excluded.history_block`,
    ).run(address.toLowerCase(), createdBlock.toString(), head.toString());
    insertChanges(db, changes);
  })();
}

/**
 * A change row in multiplier_changes (layout unchanged since the first release, so a rolled-back image still writes it)
 * and its log match in change_log_match (ADR 0054): a match row means the scheduled-change search ran; announced_block is
 * the block of the matching log, null when none matched.
 */
export function insertChanges(db: Db, changes: MultiplierChange[]): void {
  const stmt = db.prepare("INSERT OR IGNORE INTO multiplier_changes VALUES (?, ?, ?, ?, ?, ?, ?)");
  const match = db.prepare("INSERT OR IGNORE INTO change_log_match VALUES (?, ?, ?)");
  for (const c of changes) {
    stmt.run(c.token.toLowerCase(), c.block.toString(), c.timestamp, c.before.toString(), c.after.toString(), c.kind, c.logVerified ? 1 : 0);
    match.run(c.token.toLowerCase(), c.block.toString(), c.announcedBlock == null ? null : c.announcedBlock.toString());
  }
}

const CHANGES = "SELECT c.*, m.announced_block FROM multiplier_changes c LEFT JOIN change_log_match m ON m.address = c.address AND m.block = c.block";

/** Unverified changes the scheduled-change search has not run on (stored before ADR 0054), oldest first. */
export function changesToRecheck(db: Db, limit: number): MultiplierChange[] {
  return (db.prepare(`${CHANGES} WHERE c.log_verified = 0 AND m.address IS NULL ORDER BY CAST(c.block AS INTEGER) LIMIT ?`).all(limit) as ChangeRow[]).map(toChange);
}

export function saveLogMatch(db: Db, token: Hex, block: bigint, logVerified: boolean, announcedBlock: bigint | null): void {
  const [a, b] = [token.toLowerCase(), block.toString()];
  db.transaction(() => {
    db.prepare("UPDATE multiplier_changes SET log_verified = ? WHERE address = ? AND block = ?").run(logVerified ? 1 : 0, a, b);
    db.prepare("INSERT OR REPLACE INTO change_log_match VALUES (?, ?, ?)").run(a, b, announcedBlock === null ? null : announcedBlock.toString());
  })();
}

/** Stores a reading and moves the history cursor to the reading block (same transaction as any new changes). */
export function saveReading(db: Db, r: TokenReading, changes: MultiplierChange[], readAt: string): void {
  const s = (v: bigint | null) => (v === null ? null : v.toString());
  db.transaction(() => {
    insertChanges(db, changes);
    db.prepare(
      `UPDATE token_state SET history_block=?, multiplier=?, new_ui_multiplier=?, effective_at=?, read_block=?, read_at=?
       WHERE address=?`,
    ).run(r.block.toString(), s(r.multiplier), s(r.newUIMultiplier), s(r.effectiveAt), r.block.toString(), readAt, r.token.toLowerCase());
  })();
}

interface ChangeRow {
  address: Hex;
  block: string;
  timestamp: number;
  before: string;
  after: string;
  kind: MultiplierChange["kind"];
  log_verified: number;
  announced_block: string | null;
}

const toChange = (r: ChangeRow): MultiplierChange => ({
  token: r.address,
  block: BigInt(r.block),
  timestamp: r.timestamp,
  before: BigInt(r.before),
  after: BigInt(r.after),
  kind: r.kind,
  logVerified: r.log_verified === 1,
  announcedBlock: r.announced_block === null ? null : BigInt(r.announced_block),
});

export function changesFor(db: Db, address: Hex): MultiplierChange[] {
  return (db.prepare(`${CHANGES} WHERE c.address = ? ORDER BY CAST(c.block AS INTEGER)`).all(address.toLowerCase()) as ChangeRow[]).map(toChange);
}
