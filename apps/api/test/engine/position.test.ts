// Dividend accuracy (PRD 2.2: 100% on the chain vectors). Ground truth is the chain itself: for a holder whose raw
// balance did not move between block_i - 1 and block_i, balanceOfUI(block_i) - balanceOfUI(block_i - 1) is the
// distribution in base units. Recorded by scripts/spike/record-positions.mjs from public RPC.
import { describe, expect, it } from "vitest";
import { classifyChange } from "../../src/engine/classify.js";
import { loadEngineSettings } from "../../src/engine/index.js";
import { formatScaled, tokenPosition, UNIT_SCALE, type TokenInput } from "../../src/engine/position.js";
import type { PriceView } from "../../src/engine/prices.js";
import type { Hex, MultiplierChange } from "../../src/engine/types.js";
import { loadPositions, loadVectors, type RecordedHolder } from "./recorded.js";

const { cfg } = loadEngineSettings();
const fx = loadPositions();
const noPrice = (token: Hex): PriceView => ({ token, nav: null, pool: null, gap: null });
const base = (s: string) => BigInt(s.replace(".", "")); // 8-decimal string -> base units

function input(h: RecordedHolder): TokenInput {
  const before = BigInt(h.before);
  const after = BigInt(h.after);
  const change: MultiplierChange = {
    token: h.token,
    block: BigInt(h.block),
    timestamp: 0,
    before,
    after,
    kind: classifyChange(before, after, cfg.dividendLikeMaxPct),
    logVerified: true,
  };
  return {
    token: h.token,
    raw: BigInt(h.raw),
    multiplier: after,
    newUIMultiplier: after,
    effectiveAt: 0n,
    changes: [change],
    rawBefore: new Map([[change.block, BigInt(h.raw)]]),
    price: noPrice(h.token),
  };
}

/** True when the engine's dividend for this holder equals the chain's own balanceOfUI step (to one base unit). */
function matchesChain(h: RecordedHolder): boolean {
  const p = tokenPosition(input(h), 0);
  const chainStep = BigInt(h.balanceOfUIAt) - BigInt(h.balanceOfUIBefore);
  if (base(p.units) !== BigInt(h.balanceOfUIAt)) return false;
  if (p.distributions === 0) return p.dividendUnits === formatScaled(0n, UNIT_SCALE);
  const diff = base(p.dividendUnits ?? "x") - chainStep;
  return diff >= -1n && diff <= 1n;
}

describe("dividend accuracy on recorded chain vectors", () => {
  it("covers every vector token with at least one real holder", () => {
    const symbols = new Set(fx.holders.map((h) => h.symbol));
    for (const v of loadVectors().vectors) expect(symbols.has(v.symbol)).toBe(true);
  });

  it.each(fx.holders.map((h) => [h.symbol, h.holder, h] as const))("%s holder %s matches the chain", (_s, _h, h) => {
    expect(matchesChain(h)).toBe(true);
  });

  it("counts distributions and leaves the ratio change out", () => {
    const kinds = Object.fromEntries(fx.holders.map((h) => [h.symbol, tokenPosition(input(h), 0)]));
    expect(kinds.NVDAc?.distributions).toBe(1);
    expect(kinds.NVDAc?.eventsHeld).toBe(1);
    expect(kinds.SANc?.distributions).toBe(1);
    expect(kinds.PMc?.distributions).toBe(0);
    expect(kinds.PMc?.ratioChanges).toBe(1);
  });

  it("sabotage: a recorded chain value moved by two base units is caught", () => {
    const h = fx.holders.find((x) => x.symbol === "NVDAc") as RecordedHolder;
    expect(matchesChain({ ...h, balanceOfUIBefore: (BigInt(h.balanceOfUIBefore) - 2n).toString() })).toBe(false);
    expect(matchesChain({ ...h, raw: (BigInt(h.raw) + 1000n).toString() })).toBe(false);
  });
});

describe("position details", () => {
  const h = fx.holders[0] as RecordedHolder;

  it("shows a pending update only when effectiveAt is in the future", () => {
    const later = { ...input(h), newUIMultiplier: 2n * BigInt(h.after), effectiveAt: 2_000n };
    expect(tokenPosition(later, 1_000).pending).toEqual({ effectiveAt: 2_000, unitsAfter: formatScaled(BigInt(h.raw) * 2n * BigInt(h.after), UNIT_SCALE) });
    expect(tokenPosition(later, 2_000).pending).toBeNull();
  });

  it("marks history unavailable instead of inventing a dividend", () => {
    const p = tokenPosition({ ...input(h), rawBefore: new Map() }, 0);
    expect(p.dividendUnits).toBeNull();
    expect(p.dividendValueUsd).toBeNull();
    expect(p.historyUnavailable).toBe(true);
  });

  it("uses the reference price when present and labels the source", () => {
    const priced: PriceView = { token: h.token, nav: { price: 100, updatedAt: "t" }, pool: { price: 99, ts: 5, asOf: "1970-01-01T00:00:05.000Z", reserveUsd: null, volume24h: null, stale: true, source: "gecko" }, gap: -0.01 };
    const ref = tokenPosition({ ...input(h), raw: 2n * 10n ** 8n, multiplier: 10n ** 18n, price: priced }, 0);
    expect(ref.price).toEqual({ usd: 100, source: "reference", at: "t", stale: false });
    expect(ref.valueUsd).toBe(200);
    const pool = tokenPosition({ ...input(h), price: { ...priced, nav: null, gap: null } }, 0);
    expect(pool.price).toEqual({ usd: 99, source: "pool", at: 5, stale: true });
  });

  it("values dividend units at the price of one share-equivalent unit", () => {
    const m = 2n * 10n ** 18n;
    const change: MultiplierChange = { token: h.token, block: 10n, timestamp: 0, before: 10n ** 18n, after: 10n ** 18n + 10n ** 16n, kind: "distribution", logVerified: true };
    const p = tokenPosition(
      { ...input(h), raw: 10n ** 8n, multiplier: m, changes: [change], rawBefore: new Map([[10n, 10n ** 8n]]), price: { token: h.token, nav: { price: 50, updatedAt: null }, pool: null, gap: null } },
      0,
    );
    expect(p.dividendUnits).toBe("0.01000000");
    expect(p.dividendValueUsd).toBeCloseTo(0.01 * (50 / 2), 10);
  });
});
