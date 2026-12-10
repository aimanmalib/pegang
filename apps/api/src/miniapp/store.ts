// Mini app notification data (J2m, ADR 0067), in its own SQLite file (miniapp.db): per fid and host app key the notification
// URL and token the host gave, the tokens the fid follows here, a per day send count, and the last notice already handled.
// Nothing else (no wallet address, IP or name). `forget` removes everything for a fid; a host's miniapp_removed or
// notifications_disabled removes that host's token.
import Database from "better-sqlite3";
import type { Db } from "../engine/db.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mn_tokens (fid INTEGER NOT NULL, app_key TEXT NOT NULL, url TEXT NOT NULL, token TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (fid, app_key));
CREATE TABLE IF NOT EXISTS mn_follows (fid INTEGER NOT NULL, token TEXT NOT NULL, PRIMARY KEY (fid, token));
CREATE INDEX IF NOT EXISTS mn_follows_token ON mn_follows (token);
CREATE TABLE IF NOT EXISTS mn_sent (fid INTEGER NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (fid, day));
CREATE TABLE IF NOT EXISTS mn_cursor (k TEXT PRIMARY KEY, notice_id INTEGER NOT NULL);
`;

export function openMiniappDb(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

export interface Target {
  fid: number;
  url: string;
  token: string;
}

export class MiniappStore {
  constructor(private readonly db: Db) {}

  saveToken(fid: number, appKey: string, url: string, token: string, at: string): void {
    this.db
      .prepare("INSERT INTO mn_tokens (fid, app_key, url, token, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (fid, app_key) DO UPDATE SET url = excluded.url, token = excluded.token, updated_at = excluded.updated_at")
      .run(fid, appKey, url, token, at);
  }

  dropHost(fid: number, appKey: string): void {
    this.db.prepare("DELETE FROM mn_tokens WHERE fid = ? AND app_key = ?").run(fid, appKey);
  }

  /** A host said the token is no longer valid. */
  dropToken(url: string, token: string): void {
    this.db.prepare("DELETE FROM mn_tokens WHERE url = ? AND token = ?").run(url, token);
  }

  hasToken(fid: number): boolean {
    return this.db.prepare("SELECT 1 FROM mn_tokens WHERE fid = ? LIMIT 1").get(fid) !== undefined;
  }

  follows(fid: number): string[] {
    return (this.db.prepare("SELECT token FROM mn_follows WHERE fid = ? ORDER BY token").all(fid) as { token: string }[]).map((r) => r.token);
  }

  /** Adds or removes one followed token; false when adding would pass `max`. */
  setFollow(fid: number, token: string, on: boolean, max: number): boolean {
    const t = token.toLowerCase();
    if (!on) {
      this.db.prepare("DELETE FROM mn_follows WHERE fid = ? AND token = ?").run(fid, t);
      return true;
    }
    const tx = this.db.transaction(() => {
      const have = this.follows(fid);
      if (have.includes(t)) return true;
      if (have.length >= max) return false;
      this.db.prepare("INSERT INTO mn_follows (fid, token) VALUES (?, ?)").run(fid, t);
      return true;
    });
    return tx();
  }

  /** Everything stored for a fid; returns the rows removed. */
  forget(fid: number): number {
    const tx = this.db.transaction(() => {
      let n = 0;
      for (const t of ["mn_tokens", "mn_follows", "mn_sent"]) n += this.db.prepare(`DELETE FROM ${t} WHERE fid = ?`).run(fid).changes;
      return n;
    });
    return tx();
  }

  /** Notification targets of every fid that follows `token`. */
  targetsFor(token: string): Target[] {
    return this.db
      .prepare("SELECT t.fid, t.url, t.token FROM mn_follows f JOIN mn_tokens t ON t.fid = f.fid WHERE f.token = ? ORDER BY t.fid")
      .all(token.toLowerCase()) as Target[];
  }

  sentToday(fid: number, day: string): number {
    const r = this.db.prepare("SELECT n FROM mn_sent WHERE fid = ? AND day = ?").get(fid, day) as { n: number } | undefined;
    return r?.n ?? 0;
  }

  countSent(fid: number, day: string): void {
    this.db.prepare("INSERT INTO mn_sent (fid, day, n) VALUES (?, ?, 1) ON CONFLICT (fid, day) DO UPDATE SET n = n + 1").run(fid, day);
    this.db.prepare("DELETE FROM mn_sent WHERE day < ?").run(day);
  }

  cursor(): number | null {
    const r = this.db.prepare("SELECT notice_id FROM mn_cursor WHERE k = 'notices'").get() as { notice_id: number } | undefined;
    return r ? r.notice_id : null;
  }

  setCursor(id: number): void {
    this.db.prepare("INSERT INTO mn_cursor (k, notice_id) VALUES ('notices', ?) ON CONFLICT (k) DO UPDATE SET notice_id = excluded.notice_id").run(id);
  }
}
