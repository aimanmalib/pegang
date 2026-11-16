// Weekly report table in the engine database (the agent writes, the API reads). The body is canonical JSON, so the
// bytes served at /weekly/<date>.json are the bytes hashed into dataHash (same rule as notices).
import { keccak256, stringToHex } from "viem";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { canonicalJson } from "../agent/notice.js";
import type { WeeklyReport } from "./report.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS weekly_reports (
  date TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  data_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export interface WeeklyRow {
  date: string;
  body: string;
  dataHash: Hex;
  createdAt: string;
}

export function openWeeklyTable(db: Db): void {
  db.exec(SCHEMA);
}

export function hasWeeklyTable(db: Db): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'weekly_reports'").get() !== undefined;
}

/** Stores the report unless its date exists. Returns the row, or null for a duplicate. */
export function saveWeekly(db: Db, r: WeeklyReport, createdAt: string): WeeklyRow | null {
  const body = canonicalJson(r);
  const dataHash = keccak256(stringToHex(body));
  const res = db.prepare("INSERT OR IGNORE INTO weekly_reports VALUES (?, ?, ?, ?)").run(r.date, body, dataHash, createdAt);
  return res.changes === 1 ? { date: r.date, body, dataHash, createdAt } : null;
}

interface Raw {
  date: string;
  body: string;
  data_hash: Hex;
  created_at: string;
}
const toRow = (r: Raw): WeeklyRow => ({ date: r.date, body: r.body, dataHash: r.data_hash, createdAt: r.created_at });

export function weeklyByDate(db: Db, date: string): WeeklyRow | null {
  if (!hasWeeklyTable(db)) return null;
  const r = db.prepare("SELECT * FROM weekly_reports WHERE date = ?").get(date) as Raw | undefined;
  return r ? toRow(r) : null;
}

/** Report dates and hashes, newest first. */
export function weeklyList(db: Db, limit: number): { date: string; dataHash: Hex }[] {
  if (!hasWeeklyTable(db)) return [];
  return (db.prepare("SELECT * FROM weekly_reports ORDER BY date DESC LIMIT ?").all(limit) as Raw[]).map((r) => ({ date: r.date, dataHash: r.data_hash }));
}
