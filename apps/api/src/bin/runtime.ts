// Production wiring shared by the two processes: data paths, RPC readers from config/mainnet.json and limits.json, a plain
// HTTP client for prices (default user agent, no proxy) and one-line JSON logs.
import Database from "better-sqlite3";
import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadConfig } from "../config.js";
import type { Db } from "../engine/db.js";
import type { ChainReaders } from "../engine/history.js";
import type { MainnetConfig } from "../engine/index.js";
import type { HttpGet } from "../engine/prices.js";
import { queuedReaders, type QueuedReaders, type QueueLimits } from "../engine/queue.js";
import { httpRpc } from "../engine/rpc.js";

/** Folder holding both SQLite files. PEGANG_DATA_DIR in the container, ./data next to the repo otherwise. */
export function dataDir(): string {
  return resolve(process.env.PEGANG_DATA_DIR ?? "data");
}

/** Engine data: written only by the agent process. */
export const engineDbPath = () => join(dataDir(), "pegang.db");
/** Former archive balance cache of the API (before ADR 0019). Removed at start; nothing writes it now. */
export const legacyApiDbPath = () => join(dataDir(), "api.db");
/** Wallet sessions and inbox settings (PRD 4.6.3): a file of its own so "delete my data" and backups stay simple. */
export const sessionDbPath = () => join(dataDir(), "sessions.db");
/** Daily usage counts (usage/counter.ts): counts only, no address or IP; its own file. */
export const usageDbPath = () => join(dataDir(), "usage.db");
export const relayDbPath = () => join(dataDir(), "relay.db");
/** Mini app notification tokens and follows (J2m, miniapp/store.ts). */
export const miniappDbPath = () => join(dataDir(), "miniapp.db");
/** Base Sepolia (testnet) log index for /stats (sepolia/index-store.ts): public log data only; rebuilt from the chain if removed. */
export const sepoliaIndexDbPath = () => join(dataDir(), "sepolia-index.db");

export function log(event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ at: new Date().toISOString(), event, ...fields }, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
  process.stdout.write(`${line}\n`);
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export interface Readers {
  wallet: QueuedReaders;
  chain: ChainReaders;
}

/**
 * Head reads go to the primary host then each fallback within one request; archive reads walk rpc.archive; logs go to the
 * logs host, then the archive hosts (ADR 0031, ADR 0054). One client per URL, so a host that answered 403/429 rests for head and archive reads alike.
 */
export function productionReaders(mainnet: MainnetConfig): Readers {
  const limits = loadConfig<{ rpc: QueueLimits }>("limits").rpc;
  const clients = new Map<string, ReturnType<typeof httpRpc>>();
  const client = (url: string) => {
    const known = clients.get(url);
    if (known) return known;
    const made = httpRpc(url, fetch, limits.timeout_ms);
    clients.set(url, made);
    return made;
  };
  const wallet = queuedReaders(client(mainnet.rpc.primary), mainnet.rpc.fallbacks.map(client), limits, undefined, { archive: mainnet.rpc.archive.map(client) });
  // eth_getLogs: the logs host first, then the archive hosts. The logs host answers 403 for blocks outside its recent
  // window (GOOGLc 51,310,619, measured 9 Dec 2026); base.drpc.org answers those (ADR 0054).
  const logs = queuedReaders(client(mainnet.rpc.logs), mainnet.rpc.archive.map(client), limits).head;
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

/** Deletes the former on-disk archive cache (and its WAL files), which held looked-up wallets. Returns the files removed. */
export function removeLegacyApiDb(path: string): string[] {
  const files = [path, `${path}-wal`, `${path}-shm`].filter((f) => existsSync(f));
  for (const f of files) rmSync(f, { force: true });
  return files;
}
