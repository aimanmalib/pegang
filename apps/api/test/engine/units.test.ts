import { decodeFunctionData, multicall3Abi } from "viem";
import { describe, expect, it } from "vitest";
import { changePoints, firstTrue } from "../../src/engine/bisect.js";
import { classifyChange } from "../../src/engine/classify.js";
import { fetchAllTokens, toTokenRow } from "../../src/engine/coinbase.js";
import { decodeAggregate3, encodeAggregate3 } from "../../src/engine/multicall.js";
import { loadCoinbase, loadSpike, loadVectors } from "./recorded.js";

const WAD = 10n ** 18n;

describe("bisection", () => {
  it("finds the first true block", async () => {
    expect(await firstTrue(0n, 1000n, async (b) => b >= 777n)).toBe(777n);
  });

  it("finds every change point and reads each block once", async () => {
    const steps = [130n, 131n, 905n];
    let reads = 0;
    const seen = new Set<bigint>();
    const valueAt = async (b: bigint) => {
      reads += 1;
      seen.add(b);
      return steps.filter((s) => b >= s).length;
    };
    const pts = await changePoints(100n, 2000n, valueAt);
    expect(pts.map((p) => [p.block, p.before, p.after])).toEqual([
      [130n, 0, 1],
      [131n, 1, 2],
      [905n, 2, 3],
    ]);
    expect(reads).toBe(seen.size);
  });

  it("reports nothing when both ends agree", async () => {
    expect(await changePoints(1n, 10n ** 6n, async () => WAD)).toEqual([]);
  });
});

describe("change classification", () => {
  const pct = (p: number) => WAD + (WAD * BigInt(Math.round(p * 1e6))) / 100_000_000n;
  it("counts increases up to the limit as distributions", () => {
    expect(classifyChange(WAD, pct(0.0538), 5)).toBe("distribution");
    expect(classifyChange(WAD, pct(5), 5)).toBe("distribution");
  });
  it("treats larger increases and decreases as ratio changes", () => {
    expect(classifyChange(WAD, pct(5.0001), 5)).toBe("ratio");
    expect(classifyChange(WAD, WAD - 1n, 5)).toBe("ratio");
    expect(classifyChange(WAD, WAD, 5)).toBe("ratio");
  });
  it("follows the configured limit", () => {
    expect(classifyChange(WAD, pct(55.88), 60)).toBe("distribution");
  });
});

describe("aggregate3 codec against the recorded multicall", () => {
  it("re-encodes the recorded request and decodes the recorded multipliers", () => {
    const call = loadSpike().archive.calls.find(
      (c) => c.method === "eth_call" && (c.params[0] as { data: string }).data.startsWith("0x82ad56cb"),
    )!;
    const data = (call.params[0] as { data: `0x${string}` }).data;
    const { args } = decodeFunctionData({ abi: multicall3Abi, data });
    expect(encodeAggregate3([...(args[0] as never[])])).toBe(data);
    const words = decodeAggregate3(call.result as `0x${string}`).map((r) => (r.success ? BigInt(r.returnData.slice(0, 66)) : null));
    for (const m of loadVectors().multiplierNotOne) expect(words).toContain(BigInt(m.multiplier));
  });
});

describe("coinbase token list", () => {
  it("monitors exactly the tokens with first_mint_date (counts from the spike record)", () => {
    const rows = loadCoinbase().tokens.map((t) => toTokenRow(t as never));
    const want = loadVectors().coinbase;
    expect(rows.filter((r) => r !== null)).toHaveLength(want.records);
    expect(rows.filter((r) => r?.monitored === 1)).toHaveLength(want.withFirstMintDate);
    expect(rows.filter((r) => r?.nav_price !== null && r?.nav_price !== undefined)).toHaveLength(want.withNavPrice);
  });

  it("follows page tokens and stops at the page limit", async () => {
    const pages: Record<string, unknown> = {
      "https://x/t": { tokens: [{ symbol: "A" }], next_page_token: "p2" },
      "https://x/t?page_token=p2": { tokens: [{ symbol: "B" }] },
    };
    const fetchJson = async (u: string) => pages[u];
    expect((await fetchAllTokens(fetchJson, "https://x/t", 5)).map((t) => t.symbol)).toEqual(["A", "B"]);
    await expect(fetchAllTokens(fetchJson, "https://x/t", 1)).rejects.toThrow(/pages/);
  });

  it("skips records without a valid address", () => {
    expect(toTokenRow({ symbol: "X", contract_address: "0x12" })).toBeNull();
  });
});
