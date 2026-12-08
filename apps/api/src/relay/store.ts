// Relay records (SP4a, KP22): one row per relayed transaction, written as an intent BEFORE the transaction is sent and
// given its txid after, plus the public consent documents the grants point at. Lives in relay.db, apart from the engine,
// session and usage databases. No IP address is stored; per-IP day limits are counted in memory only.
import Database from "better-sqlite3";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";

export type RelayKind = "mint" | "join" | "follow" | "unfollow" | "collect";
export type RelayGroup = "pass" | "follow" | "receipt";

export const GROUP: Record<RelayKind, RelayGroup> = { mint: "pass", join: "pass", follow: "follow", unfollow: "follow", collect: "receipt" };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS consents (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, token TEXT, doc TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS consents_subject ON consents (kind, subject, token, created_at);
CREATE TABLE IF NOT EXISTS relay_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, grp TEXT NOT NULL, subject TEXT NOT NULL, ref TEXT NOT NULL,
  consent_hash TEXT, status TEXT NOT NULL, txid TEXT, day TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS relay_jobs_day ON relay_jobs (grp, day);
`;

export function openRelayDb(path: string): Db {
  const db = new Database(path);
  if (path !== ":memory:") db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

export const utcDay = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

export interface Job {
  id: number;
  kind: RelayKind;
  subject: string;
  ref: string;
  status: "intent" | "sent" | "failed";
  txid: string | null;
}

export class RelayStore {
  constructor(private readonly db: Db) {}

  saveConsent(hash: Hex, kind: "pass" | "follow", subject: Hex, token: Hex | null, doc: string, nowS: number): void {
    this.db.prepare("INSERT OR IGNORE INTO consents VALUES (?, ?, ?, ?, ?, ?)").run(hash, kind, subject.toLowerCase(), token?.toLowerCase() ?? null, doc, nowS);
  }

  consentByHash(hash: string): string | null {
    const r = this.db.prepare("SELECT doc FROM consents WHERE hash = ?").get(hash.toLowerCase()) as { doc: string } | undefined;
    return r?.doc ?? null;
  }

  /** Newest consent document for a holder (pass) or a follower and token (follow). */
  latestConsent(kind: "pass" | "follow", subject: string, token: string | null): string | null {
    const r = this.db
      .prepare("SELECT doc FROM consents WHERE kind = ? AND subject = ? AND token IS ? ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(kind, subject.toLowerCase(), token?.toLowerCase() ?? null) as { doc: string } | undefined;
    return r?.doc ?? null;
  }

  intent(kind: RelayKind, subject: Hex, ref: string, consent: Hex | null, nowS: number): number {
    const r = this.db
      .prepare("INSERT INTO relay_jobs (kind, grp, subject, ref, consent_hash, status, day, created_at) VALUES (?, ?, ?, ?, ?, 'intent', ?, ?)")
      .run(kind, GROUP[kind], subject.toLowerCase(), ref, consent, utcDay(nowS), nowS);
    return Number(r.lastInsertRowid);
  }

  sent(id: number, txid: Hex): void {
    this.db.prepare("UPDATE relay_jobs SET status = 'sent', txid = ? WHERE id = ?").run(txid, id);
  }

  failed(id: number): void {
    this.db.prepare("UPDATE relay_jobs SET status = 'failed' WHERE id = ?").run(id);
  }

  /** Jobs that count against a day limit (failed ones do not), for the whole group or one wallet. */
  countDay(grp: RelayGroup, nowS: number, subject?: Hex): number {
    const q = subject
      ? this.db.prepare("SELECT COUNT(*) AS n FROM relay_jobs WHERE grp = ? AND day = ? AND status != 'failed' AND subject = ?").get(grp, utcDay(nowS), subject.toLowerCase())
      : this.db.prepare("SELECT COUNT(*) AS n FROM relay_jobs WHERE grp = ? AND day = ? AND status != 'failed'").get(grp, utcDay(nowS));
    return (q as { n: number }).n;
  }

  /** Newest job that reached the chain for a subject and kind group (the txid an idempotent answer repeats). */
  lastSent(grp: RelayGroup, subject: Hex, ref?: string): Job | null {
    const r = (ref === undefined
      ? this.db.prepare("SELECT id, kind, subject, ref, status, txid FROM relay_jobs WHERE grp = ? AND subject = ? AND status = 'sent' ORDER BY id DESC LIMIT 1").get(grp, subject.toLowerCase())
      : this.db.prepare("SELECT id, kind, subject, ref, status, txid FROM relay_jobs WHERE grp = ? AND subject = ? AND ref = ? AND status = 'sent' ORDER BY id DESC LIMIT 1").get(grp, subject.toLowerCase(), ref)) as Job | undefined;
    return r ?? null;
  }

  jobs(): Job[] {
    return this.db.prepare("SELECT id, kind, subject, ref, status, txid FROM relay_jobs ORDER BY id").all() as Job[];
  }
}

/** Per-key count for the current UTC day, in memory (keys are client IPs; nothing is written down). */
export function dayCounter(nowS: () => number) {
  let day = "";
  const counts = new Map<string, number>();
  const roll = () => {
    const d = utcDay(nowS());
    if (d !== day) {
      day = d;
      counts.clear();
    }
  };
  return {
    over: (key: string, max: number) => {
      roll();
      return (counts.get(key) ?? 0) >= max;
    },
    add: (key: string) => {
      roll();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    },
  };
}
