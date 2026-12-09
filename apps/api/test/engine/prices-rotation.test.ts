// ADR 0055: one GeckoTerminal call per cycle over tokens with a pool, rotated so none starves; discovery for tokens
// with no pool; a refusal reads the largest pools on chain. Recorded answers: evidence/fixtures/gecko-top-pools.json.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeFunctionResult, multicall3Abi } from "viem";
import { describe, expect, it } from "vitest";
import { openDb, upsertTokens, type Db } from "../../src/engine/db.js";
import { loadEngineSettings, onchainPrices, priceLimits } from "../../src/engine/index.js";
import { poolPriceUsd, type PoolRef } from "../../src/engine/prices-onchain.js";
import { parseMulti, pollPrices, priceView, type HttpGet } from "../../src/engine/prices.js";
import type { Rpc } from "../../src/engine/rpc.js";
import type { Hex } from "../../src/engine/types.js";

const { limits, mainnet } = loadEngineSettings();
const l = priceLimits(limits);
const api = mainnet.geckoTerminalApi;
const USDC = Object.keys(mainnet.pricePools.quotes)[0] as Hex;
const DEX = Object.entries(mainnet.pricePools.kinds).find(([, k]) => k === "cl")![0];
const fx = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../evidence/fixtures/gecko-top-pools.json", import.meta.url)), "utf8")) as {
  body: unknown;
  slot0: { pool: Hex; token: Hex; tokenDecimals: number; result: Hex };
};
const addr = (i: number) => `0xb2${i.toString(16).padStart(38, "0")}` as Hex;
const poolOf = (i: number) => `0xa0${i.toString(16).padStart(38, "0")}` as Hex;

function seedTokens(db: Db, n: number): Hex[] {
  const rows = Array.from({ length: n }, (_, i) => ({
    address: addr(i), symbol: `T${i}c`, name: "x", decimals: 8, first_mint_date: "d", api_multiplier: "1",
    nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 as const,
  }));
  upsertTokens(db, rows, "now");
  return rows.map((r) => r.address);
}

/** Answers with a price and a top pool for every address whose index is below `pooledBelow`. */
function gecko(status: () => number, pooledBelow: number) {
  const calls: Hex[][] = [];
  const get: HttpGet = async (url) => {
    const list = (url.split("/multi/")[1]?.split("?")[0]?.split(",") ?? []) as Hex[];
    calls.push(list);
    const priced = list.filter((a) => parseInt(a.slice(4), 16) < pooledBelow);
    const data = priced.map((a) => {
      const i = parseInt(a.slice(4), 16);
      return {
        attributes: { address: a, price_usd: "10", total_reserve_in_usd: String(1000 + i), volume_usd: { h24: "1" } },
        relationships: { top_pools: { data: [{ id: `base_${poolOf(i)}` }] } },
      };
    });
    const included = priced.map((a) => ({
      id: `base_${poolOf(parseInt(a.slice(4), 16))}`,
      relationships: { dex: { data: { id: DEX } }, base_token: { data: { id: `base_${a}` } }, quote_token: { data: { id: `base_${USDC}` } } },
    }));
    return { status: status(), body: { data, included } };
  };
  return { get, calls };
}

describe("price rotation", () => {
  it("makes at most one GeckoTerminal call per cycle once pools are known", async () => {
    const db = openDb(":memory:");
    const tokens = seedTokens(db, 75);
    const g = gecko(() => 200, 75);
    // Learn the pools (discovery), then count calls in rotation cycles.
    for (let c = 0; c < 3; c += 1) await pollPrices(db, g.get, api, tokens, l, 100 + c * 300);
    g.calls.length = 0;
    const r = await pollPrices(db, g.get, api, tokens, l, 1000);
    expect(r.mode).toBe("rotate");
    expect(g.calls.length).toBeLessThanOrEqual(1);
    expect(r.calls).toBeLessThanOrEqual(1);
  });

  it("no token with a pool waits more than ceil(pooled / per call) cycles", async () => {
    const db = openDb(":memory:");
    const tokens = seedTokens(db, 75);
    // Every token already has a pool tick, so each cycle is a rotation cycle.
    tokens.forEach((t, i) => db.prepare("INSERT INTO pool_ticks (address, ts, pool_price, reserve_usd) VALUES (?, 50, 1, ?)").run(t, 1000 + i));
    const g = gecko(() => 200, 75);
    const bound = Math.ceil(75 / l.maxPerCall);
    const cycles = 30;
    const last = new Map<Hex, number>(tokens.map((t) => [t, -1]));
    let worst = 0;
    for (let c = 0; c < cycles; c += 1) {
      g.calls.length = 0;
      expect((await pollPrices(db, g.get, api, tokens, l, 100 + c * limits.price_poll_interval_s)).mode).toBe("rotate");
      for (const t of g.calls.flat()) {
        worst = Math.max(worst, c - last.get(t)!);
        last.set(t, c);
      }
    }
    // Gaps run to the end of the run too, so a token that is never asked again counts.
    for (const c of last.values()) worst = Math.max(worst, cycles - c);
    expect(worst).toBeLessThanOrEqual(bound);
  });

  it("asks tokens with no pool only once per discovery interval", async () => {
    const db = openDb(":memory:");
    const tokens = seedTokens(db, 40);
    const g = gecko(() => 200, 10); // tokens 10..39 never have a pool
    const modes: string[] = [];
    const cycles = Math.ceil((2 * l.discoveryIntervalS) / limits.price_poll_interval_s);
    for (let c = 0; c < cycles; c += 1) modes.push((await pollPrices(db, g.get, api, tokens, l, 100 + c * limits.price_poll_interval_s)).mode);
    const discover = modes.filter((m) => m === "discover").length;
    // First cycle discovers (nothing pooled yet); afterwards at most one discovery per interval.
    expect(discover).toBeLessThanOrEqual(1 + Math.ceil((cycles * limits.price_poll_interval_s) / l.discoveryIntervalS));
    expect(modes.filter((m) => m === "rotate").length).toBeGreaterThan(discover);
    for (const call of g.calls) expect(call.length).toBeLessThanOrEqual(l.maxPerCall);
  });
});

/** A chain that answers the head block and one aggregate3 with `words` (one per pool). */
function chain(words: Hex[]): { rpc: Rpc; seen: string[] } {
  const seen: string[] = [];
  const rpc: Rpc = {
    request: async <T,>(method: string) => {
      seen.push(method);
      if (method === "eth_blockNumber") return "0x10" as T;
      const ret = words.map((w) => ({ success: true, returnData: w }));
      return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result: ret }) as T;
    },
  } as Rpc;
  return { rpc, seen };
}

describe("on-chain fallback", () => {
  it("prices the recorded NVDAc slot0 near the GeckoTerminal price of the same minute", () => {
    const ref: PoolRef = { token: fx.slot0.token, tokenDecimals: fx.slot0.tokenDecimals, pool: fx.slot0.pool, dex: DEX, quote: USDC };
    const price = poolPriceUsd("cl", fx.slot0.result, ref, mainnet.pricePools.quotes[USDC]!.decimals)!;
    const gk = parseMulti(fx.body, 1).find((t) => t.token === fx.slot0.token)!;
    expect(Math.abs(price / gk.poolPrice - 1)).toBeLessThan(0.05);
  });

  it("v2 reserves and token0 ordering give the same price both ways", () => {
    const enc = (a: bigint, b: bigint) => `0x${a.toString(16).padStart(64, "0")}${b.toString(16).padStart(64, "0")}${"0".repeat(64)}` as Hex;
    const low = "0x0000000000000000000000000000000000000001" as Hex; // token0 when quote is USDC
    // 50 tokens (8 dp) against 5,000 USDC (6 dp) = 100 USD.
    expect(poolPriceUsd("v2", enc(50n * 10n ** 8n, 5000n * 10n ** 6n), { token: low, tokenDecimals: 8, pool: low, dex: "v", quote: USDC }, 6)).toBeCloseTo(100, 9);
    expect(poolPriceUsd("v2", enc(5000n * 10n ** 6n, 50n * 10n ** 8n), { token: addr(1), tokenDecimals: 8, pool: low, dex: "v", quote: USDC }, 6)).toBeCloseTo(100, 9);
  });

  it("a 429 reads the top pools on chain, tagged onchain, within onchainTopN", async () => {
    const db = openDb(":memory:");
    const tokens = seedTokens(db, l.onchainTopN + 5);
    await pollPrices(db, gecko(() => 200, tokens.length).get, api, tokens, l, 100);
    const c = chain(Array.from({ length: l.onchainTopN }, () => fx.slot0.result));
    const cfg = { ...onchainPrices(mainnet, { archive: c.rpc, logs: c.rpc }) };
    const r = await pollPrices(db, gecko(() => 429, tokens.length).get, api, tokens, l, 400, cfg);
    expect(r).toMatchObject({ stale: true, onchain: l.onchainTopN });
    const biggest = tokens[tokens.length - 1]!; // reserve 1000 + i: the last token is the largest
    expect(priceView(db, biggest).pool).toMatchObject({ ts: 400, source: "onchain" });
    expect(priceView(db, tokens[0]!).pool).toMatchObject({ ts: 100, source: "gecko" });
    // Still paused next cycle: no GeckoTerminal call, the chain is read again.
    const g = gecko(() => 200, tokens.length);
    const again = await pollPrices(db, g.get, api, tokens, l, 700, cfg);
    expect(g.calls).toHaveLength(0);
    expect(again).toMatchObject({ mode: "paused", calls: 0, onchain: l.onchainTopN });
  });

  it("parses the recorded top pools: Slipstream pools quoted in USDC", () => {
    for (const t of parseMulti(fx.body, 1)) expect(t.pool).toMatchObject({ dex: DEX, quote: USDC });
  });
});

describe("rollback", () => {
  it("pool_ticks keeps the five-column layout the previous image inserts into", () => {
    const db = openDb(":memory:");
    expect(() => db.prepare("INSERT INTO pool_ticks VALUES (?, ?, ?, ?, ?)").run(addr(1), 1, 2, null, null)).not.toThrow();
  });
});
