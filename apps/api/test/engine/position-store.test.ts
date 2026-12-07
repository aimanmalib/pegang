// walletPosition on a scripted chain: one aggregate3 set at head, archive balance at block_i - 1 read once then held in memory,
// zero balances left out, and an unavailable archive host marks the token instead of failing the lookup.
import { decodeFunctionData, encodeFunctionResult, multicall3Abi, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { insertChanges, openDb, saveBootstrap, upsertTokens } from "../../src/engine/db.js";
import { loadEngineSettings } from "../../src/engine/index.js";
import { memoryBalanceCache } from "../../src/engine/balance-cache.js";
import { walletPosition } from "../../src/engine/position-store.js";
import { queuedReaders } from "../../src/engine/queue.js";
import type { Rpc } from "../../src/engine/rpc.js";

const { cfg } = loadEngineSettings();
const WAD = 10n ** 18n;
const A = "0xb200000000000000000000000000000000000a0a" as Hex;
const B = "0xb200000000000000000000000000000000000b0b" as Hex;
const WALLET = "0x00000000000000000000000000000000000000cc" as Hex;
const HEAD = 1_000n;
const CHANGE = 500n;
const M = WAD + WAD / 100n; // +1% at CHANGE: a distribution
const word = (v: bigint) => `0x${v.toString(16).padStart(64, "0")}` as Hex;

function chain(balances: Record<Hex, bigint>, archiveDown = false) {
  let archiveReads = 0;
  const answer = (to: string, data: string): bigint => {
    const t = to.toLowerCase() as Hex;
    if (data.startsWith(cfg.balanceOfSelector)) return balances[t] ?? 0n;
    if (data === cfg.multiplierSelector || data === cfg.newUIMultiplierSelector) return M;
    return 0n;
  };
  const rpc: Rpc = {
    async request<T>(method: string, params: unknown[]): Promise<T> {
      if (method === "eth_blockNumber") return word(HEAD) as T;
      const [{ to, data }, tag] = params as [{ to: string; data: Hex }, string];
      if (to.toLowerCase() === cfg.multicall3.toLowerCase()) {
        const { args } = decodeFunctionData({ abi: multicall3Abi, data });
        const results = (args[0] as readonly { target: Hex; callData: Hex }[]).map((c) => ({ success: true, returnData: word(answer(c.target, c.callData)) }));
        return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result: results }) as T;
      }
      archiveReads += 1;
      if (archiveDown) throw new Error("archive host down");
      expect(BigInt(tag)).toBe(CHANGE - 1n);
      return word(answer(to, data)) as T;
    },
  };
  return { rpc, archiveReads: () => archiveReads };
}

function db() {
  const d = openDb(":memory:");
  const row = (address: Hex) => ({ address, symbol: "NVDAc", name: "x", decimals: 8, first_mint_date: "d", api_multiplier: "1", nav_price: 200, nav_price_updated_at: "t", paused_features: null, monitored: 1 as const });
  upsertTokens(d, [row(A), row(B)], "now");
  for (const t of [A, B]) saveBootstrap(d, t, 100n, HEAD, []);
  insertChanges(d, [{ token: A, block: CHANGE, timestamp: 1, before: WAD, after: M, kind: "distribution", logVerified: true }]);
  return d;
}

const limits = { concurrency: 4, retries: 1, backoff_base_ms: 0, backoff_max_ms: 0, host_cooldown_s: 0, timeout_ms: 0 };
const memCache = (nowMs: () => number = Date.now) => memoryBalanceCache({ archive_cache_s: 60, archive_cache_entries: 100 }, nowMs);
const noSleep = async () => {};

describe("walletPosition", () => {
  it("reads balances at head, archive once (cached), and leaves zero balances out", async () => {
    const d = db();
    const c = chain({ [A.toLowerCase() as Hex]: 3n * 10n ** 8n });
    const readers = queuedReaders(c.rpc, [], limits, noSleep);
    const cache = memCache();
    const p = await walletPosition(d, readers, cfg, WALLET, [A, B], 0, cache);
    expect(p.block).toBe(HEAD.toString());
    expect(p.tokens.map((t) => t.token)).toEqual([A]);
    expect(p.tokens[0]).toMatchObject({ units: "3.03000000", dividendUnits: "0.03000000", eventsHeld: 1, valueUsd: 600 });
    expect(p.noteKey).toBe("position.notCounted");
    await walletPosition(d, readers, cfg, WALLET, [A, B], 0, cache);
    expect(c.archiveReads()).toBe(1);
  });

  it("writes no row about the looked-up wallet to any database, and forgets it after archive_cache_s", async () => {
    const engine = db();
    const before = engine.serialize();
    let now = 0;
    const cache = memCache(() => now);
    const c = chain({ [A.toLowerCase() as Hex]: 3n * 10n ** 8n });
    await walletPosition(engine, queuedReaders(c.rpc, [], limits, noSleep), cfg, WALLET, [A], 0, cache);
    expect(engine.serialize().equals(before)).toBe(true);
    expect(engine.serialize().includes(Buffer.from(WALLET.slice(2)))).toBe(false);
    expect(cache.size()).toBe(1);
    now = 60_000;
    expect(cache.size()).toBe(0);
  });

  it("marks history unavailable when the archive host fails", async () => {
    const c = chain({ [A.toLowerCase() as Hex]: 10n ** 8n }, true);
    const p = await walletPosition(db(), queuedReaders(c.rpc, [], limits, noSleep), cfg, WALLET, [A], 0, memCache());
    expect(p.tokens[0]).toMatchObject({ historyUnavailable: true, dividendUnits: null, units: "1.01000000" });
  });
});

describe("position messages", () => {
  it("every i18n key the engine returns exists in both languages", async () => {
    const { loadMessages } = await import("../../src/config.js");
    const { HistoryUnavailableError } = await import("../../src/engine/queue.js");
    for (const lang of ["en", "ms"] as const) {
      const m = loadMessages(lang) as { position: Record<string, string> };
      for (const key of ["position.notCounted", new HistoryUnavailableError("x").i18nKey]) {
        expect(m.position[key.split(".")[1] as string]).toBeTruthy();
      }
    }
  });

  it("starts the archive reads of every held token together, capped by the queue (ADR 0031)", async () => {
    const d = db();
    insertChanges(d, [{ token: B, block: CHANGE, timestamp: 1, before: WAD, after: M, kind: "distribution", logVerified: true }]);
    const c = chain({ [A.toLowerCase() as Hex]: 10n ** 8n, [B.toLowerCase() as Hex]: 10n ** 8n });
    let active = 0;
    let peak = 0;
    const slow: Rpc = {
      async request<T>(method: string, params: unknown[]): Promise<T> {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 20));
        active -= 1;
        return c.rpc.request<T>(method, params);
      },
    };
    const head = queuedReaders(c.rpc, [], limits, noSleep).head;
    const archive = queuedReaders(slow, [], limits, noSleep).archive;
    const p = await walletPosition(d, { head, archive }, cfg, WALLET, [A, B], 0, memCache());
    expect(p.tokens).toHaveLength(2);
    expect(c.archiveReads()).toBe(2);
    expect(peak).toBe(2);
  });
});
