// Pool prices (PRD 4.4.4): recorded GeckoTerminal answer, batching limits, 429 = keep last values and mark stale.
import { describe, expect, it } from "vitest";
import { openDb, upsertTokens } from "../../src/engine/db.js";
import { loadEngineSettings, priceLimits } from "../../src/engine/index.js";
import { parseMulti, pollPrices, priceView, type HttpGet } from "../../src/engine/prices.js";
import type { Hex } from "../../src/engine/types.js";
import { loadPositions } from "./recorded.js";

const { limits, mainnet } = loadEngineSettings();
const l = priceLimits(limits);
const fx = loadPositions();
const api = mainnet.geckoTerminalApi;
const addr = (i: number) => `0xb2${i.toString(16).padStart(38, "0")}` as Hex;

/** Answers every multi request with one tick per address; `status` decides the HTTP status per call. */
function gecko(status: (call: number) => number, price = 10) {
  const urls: string[] = [];
  const get: HttpGet = async (url) => {
    urls.push(url);
    const list = url.split("/multi/")[1]?.split("?")[0]?.split(",") ?? [];
    const body = { data: list.map((a) => ({ attributes: { address: a, price_usd: String(price), total_reserve_in_usd: "5", volume_usd: { h24: "7" } } })) };
    return { status: status(urls.length), body };
  };
  return { get, urls };
}

describe("GeckoTerminal multi", () => {
  it("parses the recorded answer for every vector token", () => {
    const ticks = parseMulti(fx.geckoTerminalMulti.body, 1);
    expect(ticks).toHaveLength(3);
    for (const t of ticks) {
      expect(t.token).toMatch(/^0x[0-9a-f]{40}$/);
      expect(t.poolPrice).toBeGreaterThan(0);
    }
  });

  it("limits addresses per call and calls per cycle from limits.json", async () => {
    const db = openDb(":memory:");
    const tokens = Array.from({ length: l.maxPerCall * l.maxCalls + 5 }, (_, i) => addr(i));
    const g = gecko(() => 200);
    const r = await pollPrices(db, g.get, api, tokens, l, 100);
    expect(r.calls).toBe(l.maxCalls);
    expect(r.skipped).toBe(5);
    for (const u of g.urls) expect(u.split("/multi/")[1]?.split("?")[0]?.split(",").length).toBeLessThanOrEqual(30);
    expect(r.stale).toBe(false);
  });

  it("429 keeps the last price, marks it stale and pauses the host", async () => {
    const db = openDb(":memory:");
    const t = addr(1);
    await pollPrices(db, gecko(() => 200, 12).get, api, [t], l, 100);
    const refused = gecko(() => 429, 99);
    const r = await pollPrices(db, refused.get, api, [t], l, 400);
    expect(r.stale).toBe(true);
    const view = priceView(db, t);
    expect(view.pool).toMatchObject({ price: 12, ts: 100, stale: true });
    // Paused: no call until stopAfterRefusalS has passed.
    const paused = gecko(() => 200, 13);
    expect((await pollPrices(db, paused.get, api, [t], l, 400 + l.stopAfterRefusalS - 1)).calls).toBe(0);
    expect(paused.urls).toHaveLength(0);
    await pollPrices(db, paused.get, api, [t], l, 400 + l.stopAfterRefusalS);
    expect(priceView(db, t).pool).toMatchObject({ price: 13, stale: false });
  });

  it("an old tick is stale once the caller passes the time, and carries its ISO time", async () => {
    const db = openDb(":memory:");
    const t = addr(3);
    await pollPrices(db, gecko(() => 200, 12).get, api, [t], l, 100);
    expect(priceView(db, t).pool).toMatchObject({ asOf: "1970-01-01T00:01:40.000Z", stale: false, source: "gecko" });
    expect(priceView(db, t, 100 + 3600, 3600).pool?.stale).toBe(false);
    expect(priceView(db, t, 100 + 3601, 3600).pool?.stale).toBe(true);
    // A refused call flags the cycle, but with the clock a fresh tick is not stale (ADR 0056).
    await pollPrices(db, gecko(() => 429, 99).get, api, [t], l, 200);
    expect(priceView(db, t).pool?.stale).toBe(true);
    expect(priceView(db, t, 200, 3600).pool?.stale).toBe(false);
  });

  it("gap = pool / reference - 1 only when the reference exists", async () => {
    const db = openDb(":memory:");
    const t = addr(2);
    await pollPrices(db, gecko(() => 200, 102).get, api, [t], l, 100);
    expect(priceView(db, t).gap).toBeNull();
    upsertTokens(
      db,
      [{ address: t, symbol: "AAPLc", name: "x", decimals: 8, first_mint_date: "d", api_multiplier: "1", nav_price: 100, nav_price_updated_at: "t", paused_features: null, monitored: 1 }],
      "now",
    );
    expect(priceView(db, t).gap).toBeCloseTo(0.02, 12);
  });
});
