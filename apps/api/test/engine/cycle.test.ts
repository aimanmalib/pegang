// Engine cycles on an in-memory database and a scripted chain: bootstrap, continuous poll, exact block, idempotence.
import { decodeFunctionData, encodeFunctionResult, multicall3Abi, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { pollMultipliers, syncTokens } from "../../src/engine/cycle.js";
import { changesFor, openDb } from "../../src/engine/db.js";
import { loadEngineSettings } from "../../src/engine/index.js";
import { RpcCallError, type Rpc } from "../../src/engine/rpc.js";

const { cfg } = loadEngineSettings();
const WAD = 10n ** 18n;
const A = "0xb200000000000000000000000000000000000a0a" as Hex;
const B = "0xb200000000000000000000000000000000000b0b" as Hex;
const C = "0xb200000000000000000000000000000000000c0c" as Hex;
const start = cfg.historyStartBlock;

/** Scripted chain: per token, creation block and multiplier steps [block, value]. */
function chain(spec: Record<Hex, { created: bigint; steps: [bigint, bigint][] }>, logBlocks: Set<bigint>) {
  let head = start + 1000n;
  const word = (v: bigint) => `0x${v.toString(16).padStart(64, "0")}` as Hex;
  const multiplierAt = (t: string, b: bigint): bigint | null => {
    const s = spec[t.toLowerCase() as Hex];
    if (!s || b < s.created) return null;
    return s.steps.filter(([at]) => b >= at).reduce((_, [, v]) => v, WAD);
  };
  const single = (to: string, data: string, b: bigint): Hex | null => {
    if (data !== cfg.multiplierSelector && data !== cfg.newUIMultiplierSelector && data !== cfg.effectiveAtSelector) return null;
    const m = multiplierAt(to, b);
    if (m === null) return null;
    return word(data === cfg.effectiveAtSelector ? 0n : m);
  };
  const archive: Rpc = {
    async request<T>(method: string, params: unknown[]): Promise<T> {
      if (method === "eth_blockNumber") return `0x${head.toString(16)}` as T;
      if (method === "eth_getBlockByNumber") return { timestamp: `0x${(1_700_000_000n + BigInt(params[0] as string)).toString(16)}` } as T;
      const [{ to, data }, tag] = params as [{ to: string; data: Hex }, string];
      const b = BigInt(tag);
      if (to.toLowerCase() === cfg.multicall3.toLowerCase()) {
        const { args } = decodeFunctionData({ abi: multicall3Abi, data });
        const results = (args[0] as readonly { target: Hex; callData: Hex }[]).map((c) => {
          const out = single(c.target, c.callData, b);
          return { success: out !== null, returnData: out ?? ("0x" as Hex) };
        });
        return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result: results }) as T;
      }
      const out = single(to, data, b);
      if (out === null) throw new RpcCallError("execution reverted", 3);
      return out as T;
    },
  };
  const logs: Rpc = {
    async request<T>(_m: string, params: unknown[]): Promise<T> {
      const q = params[0] as { fromBlock: string };
      return (logBlocks.has(BigInt(q.fromBlock)) ? [{ topics: [cfg.uiMultiplierUpdatedTopic] }] : []) as T;
    },
  };
  return { readers: { archive, logs }, setHead: (h: bigint) => (head = h) };
}

const tokenPage = {
  tokens: [
    { contract_address: A, symbol: "NVDAc", name: "A", decimals: 8, multiplier: 1.0005, first_mint_date: "2026-08-12T00:00:00Z", nav_price: 1 },
    { contract_address: B, symbol: "AAPLc", name: "B", decimals: 8, multiplier: 1, first_mint_date: "2026-08-12T00:00:00Z" },
    { contract_address: C, symbol: "TSLAc", name: "C", decimals: 8, multiplier: 1 },
  ],
};

describe("engine cycles", () => {
  it("bootstraps history, then finds a later change at its exact block, once", async () => {
    const db = openDb(":memory:");
    const now = new Date("2026-11-16T00:00:00Z");
    expect(await syncTokens(db, async () => tokenPage, "https://x/t", 5, now)).toBe(2);

    const first = WAD + 538n * 10n ** 12n;
    const later = first + 377n * 10n ** 12n;
    const c = chain(
      {
        [A.toLowerCase() as Hex]: { created: start + 10n, steps: [[start + 120n, first], [start + 1333n, later]] },
        [B.toLowerCase() as Hex]: { created: start + 50n, steps: [] },
      },
      new Set([start + 120n]),
    );

    const r1 = await pollMultipliers(db, c.readers, cfg, 6, now, 0);
    expect(r1.bootstrapped).toEqual([A.toLowerCase(), B.toLowerCase()].sort());
    expect(r1.newChanges.map((x) => x.block)).toEqual([start + 120n]);

    c.setHead(start + 2000n);
    const r2 = await pollMultipliers(db, c.readers, cfg, 6, now, 0);
    expect(r2.newChanges).toHaveLength(1);
    expect(r2.newChanges[0]).toMatchObject({ block: start + 1333n, before: first, after: later, kind: "distribution", logVerified: false });

    const r3 = await pollMultipliers(db, c.readers, cfg, 6, now, 0);
    expect(r3.newChanges).toEqual([]);
    const stored = changesFor(db, A);
    expect(stored.map((x) => [x.block, x.logVerified])).toEqual([
      [start + 120n, true],
      [start + 1333n, false],
    ]);
    expect(changesFor(db, B)).toEqual([]);
  });

  it("bounds bootstraps per cycle and reports what is pending", async () => {
    const db = openDb(":memory:");
    const now = new Date("2026-11-16T00:00:00Z");
    await syncTokens(db, async () => tokenPage, "https://x/t", 5, now);
    const c = chain(
      {
        [A.toLowerCase() as Hex]: { created: start + 10n, steps: [] },
        [B.toLowerCase() as Hex]: { created: start + 50n, steps: [] },
      },
      new Set(),
    );
    const r = await pollMultipliers(db, c.readers, cfg, 1, now, 0);
    expect(r.bootstrapped).toHaveLength(1);
    expect(r.pendingBootstrap).toBe(1);
  });
});
