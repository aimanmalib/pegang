// Production wiring shared by the two processes: data paths, RPC readers from config/mainnet.json and limits.json, a plain
// HTTP client for prices (default user agent, no proxy) and one-line JSON logs.
import Database from "better-sqlite3";
import { join, resolve } from "node:path";
import { loadConfig } from "../config.js";
import type { Db } from "../engine/db.js";
import type { ChainReaders } from "../engine/history.js";
import type { MainnetConfig } from "../engine/index.js";
import { POSITION_SCHEMA } from "../engine/position-store.js";
import type { HttpGet } from "../engine/prices.js";
import { queuedReaders, type QueuedReaders, type QueueLimits } from "../engine/queue.js";
import { httpRpc } from "../engine/rpc.js";

/** Folder holding both SQLite files. PEGANG_DATA_DIR in the container, ./data next to the repo otherwise. */
export function dataDir(): string {
  return resolve(process.env.PEGANG_DATA_DIR ?? "data");
}

/** Engine data: written only by the agent process. */
export const engineDbPath = () => join(dataDir(), "pegang.db");
/** Data the API process writes itself (archive balance cache). */
export const apiDbPath = () => join(dataDir(), "api.db");
/** Wallet sessions and inbox settings (PRD 4.6.3): a file of its own so "delete my data" and backups stay simple. */
export const sessionDbPath = () => join(dataDir(), "sessions.db");

export function log(event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ at: new Date().toISOString(), event, ...fields }, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
  process.stdout.write(`${line}\n`);
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export interface Readers {
  wallet: QueuedReaders;
  chain: ChainReaders;
}

/** Head reads go to the primary host then each fallback; archive reads to the primary; logs to the logs host. */
export function productionReaders(mainnet: MainnetConfig): Readers {
  const limits = loadConfig<{ rpc: QueueLimits }>("limits").rpc;
  const wallet = queuedReaders(httpRpc(mainnet.rpc.primary), mainnet.rpc.headFallbacks.map((u) => httpRpc(u)), limits);
  const logs = queuedReaders(httpRpc(mainnet.rpc.logs), [], limits).head;
  return { wallet, chain: { archive: wallet.archive, logs } };
}

export const httpGet: HttpGet = async (url) => {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const body: unknown = res.ok ? await res.json() : null;
  return { status: res.status, body };
};

/** The engine database opened for reading only; waits up to `waitS` seconds for the agent to create it. */
export async function openEngineReadOnly(path: string, waitS: number): Promise<Db> {
  for (let i = 0; ; i += 1) {
    try {
      const db = new Database(path, { readonly: true, fileMustExist: true });
      db.prepare("SELECT COUNT(*) FROM tokens").get();
      return db;
    } catch (e) {
      if (i >= waitS) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

/** The API's own database: the archive balance cache only. */
export function openApiDb(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec(POSITION_SCHEMA);
  return db;
}
