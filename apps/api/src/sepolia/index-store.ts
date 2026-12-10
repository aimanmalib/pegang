// Base Sepolia (testnet) event index for /stats and /v1/stats (SP5, KP24): the mirror contracts' Notice, PassIssued,
// Followed and Unfollowed logs, stored as read, plus the last block scanned. Counts come from SQL over these rows; the
// read-only audit script (scripts/chain/audit-sepolia.mjs) computes the same figures its own way, and the anvil test
// checks that both agree. No IP, user agent or off chain data is stored: only what the public logs already say.
import Database from "better-sqlite3";
import type { Db } from "../engine/db.js";

export type IndexedKind = "notice" | "pass" | "follow" | "unfollow";

export interface IndexedEvent {
  block: bigint;
  logIndex: number;
  kind: IndexedKind;
  /** Wallet (pass holder or follower); null for notices. */
  wallet: string | null;
  /** Token for follows; null otherwise. */
  token: string | null;
  /** Notice uri and data hash; null otherwise. */
  uri: string | null;
  hash: string | null;
}

export interface IndexCounts {
  notices: number;
  uniqueUri: number;
  uniqueHash: number;
  passes: number;
  holders: number;
  followers: number;
  distinctUsers: number;
  projectHits: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sepolia_events (
  block INTEGER NOT NULL, log_index INTEGER NOT NULL, kind TEXT NOT NULL, wallet TEXT, token TEXT, uri TEXT, hash TEXT,
  PRIMARY KEY (block, log_index));
CREATE TABLE IF NOT EXISTS sepolia_cursor (contracts TEXT PRIMARY KEY, last_block INTEGER NOT NULL);
CREATE TEMP TABLE IF NOT EXISTS project (wallet TEXT PRIMARY KEY);
`;

export function openIndexDb(path: string): Db {
  const db = new Database(path);
  if (path !== ":memory:") db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

export class SepoliaIndex {
  /** `contracts` names the deployment (agent:pass); a new deployment starts a fresh index. */
  constructor(
    private readonly db: Db,
    private readonly contracts: string,
    projectWallets: string[],
  ) {
    const known = db.prepare("SELECT contracts FROM sepolia_cursor").all() as { contracts: string }[];
    if (known.some((k) => k.contracts !== contracts)) db.exec("DELETE FROM sepolia_events; DELETE FROM sepolia_cursor;");
    db.exec("DELETE FROM project");
    const add = db.prepare("INSERT OR IGNORE INTO project (wallet) VALUES (?)");
    for (const w of projectWallets) add.run(w.toLowerCase());
  }

  /** Last block already scanned, or null before the first page. */
  lastBlock(): bigint | null {
    const r = this.db.prepare("SELECT last_block FROM sepolia_cursor WHERE contracts = ?").get(this.contracts) as { last_block: number } | undefined;
    return r ? BigInt(r.last_block) : null;
  }

  /** Store one scanned page and move the cursor in one transaction, so a crash never skips or doubles a page. */
  addPage(events: IndexedEvent[], toBlock: bigint): void {
    const ins = this.db.prepare(
      "INSERT OR IGNORE INTO sepolia_events (block, log_index, kind, wallet, token, uri, hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    const cur = this.db.prepare(
      "INSERT INTO sepolia_cursor (contracts, last_block) VALUES (?, ?) ON CONFLICT (contracts) DO UPDATE SET last_block = excluded.last_block",
    );
    this.db.transaction(() => {
      for (const e of events) {
        ins.run(Number(e.block), e.logIndex, e.kind, e.wallet?.toLowerCase() ?? null, e.token?.toLowerCase() ?? null, e.uri, e.hash?.toLowerCase() ?? null);
      }
      cur.run(this.contracts, Number(toBlock));
    })();
  }

  /** Tokens `wallet` follows now: the latest follow or unfollow event per token is a follow. Read per request, never stored elsewhere. */
  followedTokens(wallet: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT e.token FROM sepolia_events e WHERE e.kind = 'follow' AND e.wallet = ?
          AND NOT EXISTS (SELECT 1 FROM sepolia_events l WHERE l.kind IN ('follow', 'unfollow') AND l.wallet = e.wallet AND l.token = e.token
            AND (l.block > e.block OR (l.block = e.block AND l.log_index > e.log_index)))`,
      )
      .all(wallet.toLowerCase()) as { token: string }[];
    return [...new Set(rows.map((r) => r.token))];
  }

  counts(): IndexCounts {
    const one = (sql: string) => (this.db.prepare(sql).get() as { n: number }).n;
    // Follow state per (wallet, token) = the kind of its latest event; a wallet is a follower while any state is "follow".
    const latest = `SELECT e.wallet, e.kind FROM sepolia_events e
      WHERE e.kind IN ('follow', 'unfollow') AND e.wallet NOT IN (SELECT wallet FROM project)
        AND NOT EXISTS (SELECT 1 FROM sepolia_events l WHERE l.kind IN ('follow', 'unfollow') AND l.wallet = e.wallet AND l.token = e.token
          AND (l.block > e.block OR (l.block = e.block AND l.log_index > e.log_index)))`;
    const holders = "SELECT DISTINCT wallet FROM sepolia_events WHERE kind = 'pass' AND wallet NOT IN (SELECT wallet FROM project)";
    const followers = `SELECT DISTINCT wallet FROM (${latest}) WHERE kind = 'follow'`;
    return {
      notices: one("SELECT COUNT(*) AS n FROM sepolia_events WHERE kind = 'notice'"),
      uniqueUri: one("SELECT COUNT(DISTINCT uri) AS n FROM sepolia_events WHERE kind = 'notice'"),
      uniqueHash: one("SELECT COUNT(DISTINCT hash) AS n FROM sepolia_events WHERE kind = 'notice'"),
      passes: one("SELECT COUNT(*) AS n FROM sepolia_events WHERE kind = 'pass' AND wallet NOT IN (SELECT wallet FROM project)"),
      holders: one(`SELECT COUNT(*) AS n FROM (${holders})`),
      followers: one(`SELECT COUNT(*) AS n FROM (${followers})`),
      distinctUsers: one(`SELECT COUNT(*) AS n FROM (${holders} UNION ${followers})`),
      projectHits: one("SELECT COUNT(*) AS n FROM sepolia_events WHERE kind <> 'notice' AND wallet IN (SELECT wallet FROM project)"),
    };
  }
}
