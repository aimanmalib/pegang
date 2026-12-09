// Weekly report (PRD 4.6.4): recorded pool ticks from the agent's first night, a frozen synthetic weekend for full
// coverage, the Monday schedule, and the routes.
import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { keccak256, stringToHex, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { loadConfig, loadMessages } from "../../src/config.js";
import { upsertTokens, type Db } from "../../src/engine/db.js";
import { pollPrices } from "../../src/engine/prices.js";
import type { Hex } from "../../src/engine/types.js";
import { insertNotice, noticeById, tokensNow } from "../../src/agent/store.js";
import { buildWeekly, covers, largestGap, mondayOf, type WeeklyLimits } from "../../src/weekly/report.js";
import { weeklyCycle } from "../../src/weekly/schedule.js";
import { openWeeklyTable, weeklyByDate } from "../../src/weekly/store.js";
import { registerWeeklyRoutes, weeklyPost, type WeeklyText } from "../../src/weekly/routes.js";
import { A, B, change, freshDb, readToken, row } from "../agent/fixture.js";

const MON_16 = Date.UTC(2026, 10, 16) / 1000;
const MON_23 = Date.UTC(2026, 10, 23) / 1000;
const L: WeeklyLimits = { weekend_from_h: -51, weekend_to_h: 0, run_hour_utc: 13, coverage_max_gap_s: 3600, check_interval_s: 600, list_limit: 12 };

interface Recorded {
  tokens: { symbol: string; address: Hex; nav_price: number; nav_updated_at: string }[];
  ticks: [Hex, number, number, number | null, number | null][];
}
const REC = JSON.parse(readFileSync(new URL("../../../../evidence/fixtures/pool-ticks-2026-11-15.json", import.meta.url), "utf8")) as Recorded;

function db(): Db {
  const d = freshDb();
  openWeeklyTable(d);
  return d;
}

function tick(d: Db, a: Hex, ts: number, pool: number, nav: number, reserve: number | null = 1000) {
  d.prepare("INSERT INTO pool_ticks (address, ts, pool_price, reserve_usd, volume_24h) VALUES (?, ?, ?, ?, ?)").run(a, ts, pool, reserve, 50);
  d.prepare("INSERT INTO nav_ticks VALUES (?, ?, ?, ?)").run(a, ts, nav, null);
}

function loadRecorded(d: Db) {
  for (const t of REC.tokens) readToken(d, t.address, t.symbol, 100n, 10n ** 18n);
  const nav = new Map(REC.tokens.map((t) => [t.address, t.nav_price]));
  for (const [a, ts, pool, reserve, vol] of REC.ticks) {
    d.prepare("INSERT INTO pool_ticks (address, ts, pool_price, reserve_usd, volume_24h) VALUES (?, ?, ?, ?, ?)").run(a, ts, pool, reserve, vol);
    d.prepare("INSERT INTO nav_ticks VALUES (?, ?, ?, ?)").run(a, ts, nav.get(a)!, null);
  }
}

/** Synthetic weekend for 23 Nov: A every 30 min (covered), B with a 2 h hole (not covered). */
function synthetic(d: Db) {
  readToken(d, A, "NVDAc", 100n, 10n ** 18n, { m: 2n * 10n ** 18n, at: BigInt(MON_23 + 2 * 86_400) }, [change(A, 7n, 1n, 2n)]);
  readToken(d, B, "AAPLc", 100n, 10n ** 18n, { m: 3n * 10n ** 18n, at: BigInt(MON_23 + 8 * 86_400) });
  const from = MON_23 - 51 * 3600;
  for (let ts = from, i = 0; ts <= MON_23; ts += 1800, i++) {
    tick(d, A, ts, 100 + (i === 10 ? 3 : i === 40 ? -2 : 0), 100);
    if (ts < from + 10 * 3600 || ts > from + 12 * 3600) tick(d, B, ts, 200, 200);
  }
  // Changes: one inside last week, one just before it, one in the report week itself.
  for (const [blk, ts] of [[1n, MON_23 - 3 * 86_400], [2n, MON_23 - 7 * 86_400 - 1], [3n, MON_23 + 60]] as const) {
    d.prepare("INSERT INTO multiplier_changes VALUES (?, ?, ?, ?, ?, ?, ?)").run(A, blk.toString(), ts, "1", "2", "distribution", 1);
  }
}

describe("weekly windows", () => {
  it("mondayOf and covers", () => {
    expect(mondayOf(MON_16)).toBe(MON_16);
    expect(mondayOf(MON_16 + 6 * 86_400 + 86_399)).toBe(MON_16);
    expect(mondayOf(MON_16 - 1)).toBe(MON_16 - 7 * 86_400);
    expect(covers([10, 20, 30], 0, 40, 10)).toBe(true);
    expect(covers([10, 25, 30], 0, 40, 10)).toBe(false);
    expect(covers([11, 20], 0, 30, 10)).toBe(false);
    expect(covers([], 0, 1, 10)).toBe(false);
    expect(largestGap([10, 25, 30], 0, 40)).toBe(15);
    expect(largestGap([11, 20], 0, 30)).toBe(11);
    expect(largestGap([], 0, 30)).toBe(30);
  });
});

describe("weekly report on recorded ticks", () => {
  it("the agent's first night (Sunday 20:50 UTC on) does not cover the 16 Nov weekend: the report lists every token as not covered, with no notice", () => {
    const d = db();
    loadRecorded(d);
    const r = buildWeekly(d, tokensNow(d), MON_16, L);
    expect(r.tokens).toEqual([]);
    expect(r.coverage).toEqual({ maxGapS: L.coverage_max_gap_s });
    expect(r.notCovered.map((t) => t.symbol)).toEqual(REC.tokens.map((t) => t.symbol).sort());
    const from = MON_16 + L.weekend_from_h * 3600;
    for (const t of r.notCovered) {
      const mine = REC.ticks.filter((x) => x[0] === t.token && x[1] >= from && x[1] <= MON_16).map((x) => x[1]).sort((a, b) => a - b);
      expect(t).toMatchObject({ reason: "gap", ticks: mine.length, largestGapS: largestGap(mine, from, MON_16) });
      expect(t.largestGapS).toBeGreaterThan(L.coverage_max_gap_s);
    }
    expect(weeklyCycle(d, L, new Date((MON_16 + 13 * 3600) * 1000), true)).toEqual({ outcome: "built", date: "2026-11-16", noticeId: null });
    expect(weeklyByDate(d, "2026-11-16")).not.toBeNull();
  });

  it("a weekend with no readings at all builds nothing", () => {
    const d = db();
    loadRecorded(d);
    expect(weeklyCycle(d, L, new Date((MON_16 - 7 * 86_400 + 13 * 3600) * 1000), true).outcome).toBe("not_covered");
    expect(weeklyByDate(d, "2026-11-09")).toBeNull();
  });

  it("over the recorded span: the real 65 minute hole fails a 30 minute rule; with a wider rule the gaps match a brute force", () => {
    const d = db();
    loadRecorded(d);
    const first = Math.min(...REC.ticks.map((t) => t[1]));
    const last = Math.max(...REC.ticks.map((t) => t[1]));
    const span: WeeklyLimits = { ...L, weekend_from_h: (first - MON_16) / 3600, weekend_to_h: (last - MON_16) / 3600, coverage_max_gap_s: 1800 };
    expect(buildWeekly(d, tokensNow(d), MON_16, span).tokens).toEqual([]);
    const r = buildWeekly(d, tokensNow(d), MON_16, { ...span, coverage_max_gap_s: 3900 });
    expect(r.notCovered).toEqual([]);
    expect(r.tokens.map((t) => t.symbol)).toEqual(REC.tokens.map((t) => t.symbol).sort());
    for (const t of r.tokens) {
      const nav = REC.tokens.find((x) => x.address === t.token)!.nav_price;
      const mine = REC.ticks.filter((x) => x[0] === t.token);
      const gaps = mine.map((x) => Math.round((x[2] / nav - 1) * 1e6) / 1e6);
      expect(t.ticks).toBe(mine.length);
      expect(t.gapMax.gap).toBe(Math.max(...gaps));
      expect(t.gapMin.gap).toBe(Math.min(...gaps));
      expect(t.gapMax.gap).toBeGreaterThanOrEqual(t.gapMin.gap);
      expect(t.reserveUsd).toBe(mine[mine.length - 1]![3]);
    }
  });
});

describe("weekly report on a full synthetic weekend", () => {
  it("highest and lowest gap with their times, coverage, last week's changes and this week's scheduled updates", () => {
    const d = db();
    synthetic(d);
    insertNotice(d, { kind: 3, token: A, symbol: "NVDAc", ref: "1", before: "1", after: "2", block: "1", timestamp: 1, source: "chain" }, "offchain", "2026-11-20T00:00:00.000Z");
    insertNotice(d, { kind: 3, token: A, symbol: "NVDAc", ref: "0", before: "1", after: "2", block: "0", timestamp: 1, source: "chain" }, "offchain", "2026-11-15T23:59:59.000Z");
    const r = buildWeekly(d, tokensNow(d), MON_23, L);
    expect(r.date).toBe("2026-11-23");
    expect(r.tokens).toHaveLength(1);
    const from = MON_23 - 51 * 3600;
    expect(r.tokens[0]).toMatchObject({ symbol: "NVDAc", ticks: 103, gapMax: { gap: 0.03, ts: from + 10 * 1800 }, gapMin: { gap: -0.02, ts: from + 40 * 1800 }, reserveUsd: 1000 });
    expect(r.notCovered).toEqual([{ token: B, symbol: "AAPLc", reason: "gap", ticks: 98, largestGapS: 3 * 3600 }]);
    expect(r.changes.map((c) => c.block)).toEqual(["1"]);
    expect(r.notices.map((n) => n.symbol)).toEqual(["NVDAc"]);
    expect(r.scheduled).toEqual([{ token: A, symbol: "NVDAc", newMultiplier: (2n * 10n ** 18n).toString(), effectiveAt: String(MON_23 + 2 * 86_400) }]);
  });

  it("the schedule waits for Monday 13:00 UTC, builds once, and records a kind 6 notice only when notices go on chain", () => {
    const d = db();
    synthetic(d);
    const at = (h: number) => new Date((MON_23 + h * 3600) * 1000);
    expect(weeklyCycle(d, L, at(12.99), false).outcome).toBe("wait");
    expect(weeklyCycle(d, L, at(13), false)).toEqual({ outcome: "built", date: "2026-11-23", noticeId: null });
    expect(weeklyCycle(d, L, at(14), true).outcome).toBe("exists");
    const row1 = weeklyByDate(d, "2026-11-23")!;
    expect(keccak256(stringToHex(row1.body))).toBe(row1.dataHash);

    const d2 = db();
    synthetic(d2);
    const r = weeklyCycle(d2, L, at(13), true);
    expect(r.outcome).toBe("built");
    const n = noticeById(d2, r.noticeId!)!;
    expect(n).toMatchObject({ kind: 6, token: zeroAddress, ref: "2026-11-23", status: "queued" });
    expect(JSON.parse(n.body)).toMatchObject({ after: weeklyByDate(d2, "2026-11-23")!.dataHash, source: "weekly_report" });
  });
});

describe("price cycle records the reference price at each pool tick", () => {
  it("nav_ticks gets the tokens table reference price, none for tokens without one", async () => {
    const d = db();
    upsertTokens(d, [{ ...row(A, "NVDAc"), nav_price: 180.5, nav_price_updated_at: "2026-11-20T20:59:00Z" }, row(B, "AAPLc")], "2026-11-20T21:00:00Z");
    const body = { data: [A, B].map((a) => ({ attributes: { address: a, price_usd: "181", total_reserve_in_usd: "5000", volume_usd: { h24: "10" } } })) };
    await pollPrices(d, async () => ({ status: 200, body }), "https://gt.test", [A, B], { maxPerCall: 30, maxCalls: 1, stopAfterRefusalS: 60, onchainTopN: 0, discoveryIntervalS: 3600 }, 1000);
    expect(d.prepare("SELECT address, ts, nav_price, nav_updated_at FROM nav_ticks").all()).toEqual([{ address: A, ts: 1000, nav_price: 180.5, nav_updated_at: "2026-11-20T20:59:00Z" }]);
  });
});

describe("weekly routes and post draft", () => {
  const text = (l: "en" | "ms") => (loadMessages(l) as { weekly: WeeklyText }).weekly;

  async function app() {
    const d = db();
    synthetic(d);
    weeklyCycle(d, L, new Date((MON_23 + 13 * 3600) * 1000), false);
    const a = Fastify();
    const nowS = () => MON_23 + 7 * 86_400 + 12 * 3600; // Monday 30 Nov, before the run hour
    registerWeeklyRoutes(a, { db: d, limit: 12, publicUrl: "https://example.test", text: { en: text("en"), ms: text("ms") }, runHourUtc: L.run_hour_utc, nowS });
    a.setNotFoundHandler((_req, reply) => reply.code(404).send("spa"));
    return a;
  }

  it("serves the hashed bytes, the list, the report with EN and BM post drafts; the page path falls through", async () => {
    const a = await app();
    const r = await a.inject("/weekly/2026-11-23.json");
    expect(r.statusCode).toBe(200);
    expect(keccak256(stringToHex(r.body))).toBe(r.headers["x-data-hash"]);
    expect((await a.inject("/weekly/2026-11-23")).body).toBe("spa");
    expect((await a.inject("/weekly/2026-11-30.json")).statusCode).toBe(404);
    expect((await a.inject("/api/weekly")).json()).toEqual([{ date: "2026-11-23", dataHash: r.headers["x-data-hash"] }]);
    expect((await a.inject("/api/weekly/x")).statusCode).toBe(404);
    // A Monday without a report answers 200 with the reason; a later Monday or another weekday stays 404.
    expect((await a.inject("/api/weekly/2026-11-16")).json()).toEqual({ date: "2026-11-16", report: null, reason: "no_readings" });
    expect((await a.inject("/api/weekly/2026-11-30")).json()).toEqual({ date: "2026-11-30", report: null, reason: "pending" });
    expect((await a.inject("/api/weekly/2026-12-07")).statusCode).toBe(404);
    expect((await a.inject("/api/weekly/2026-11-24")).statusCode).toBe(404);
    const v = (await a.inject("/api/weekly/2026-11-23")).json() as { document: string; post: { en: string; ms: string } };
    expect(v.document).toBe("https://example.test/weekly/2026-11-23.json");
    expect(v.post.en).toContain("NVDAc");
    expect(v.post.en).toContain("-2.00%");
    expect(v.post.en).toContain("+3.00%");
    expect(v.post.ms).toContain("NVDAc");
  });

  it("post drafts fit an X post with the real public URL, the longest symbol and wide gaps, in EN and BM", () => {
    const url = `${loadConfig<{ web: { public_url: string } }>("limits").web.public_url}/weekly/2026-11-23`;
    const base = { gapMax: { gap: -0.123456, ts: 0 }, gapMin: { gap: -0.999999, ts: 0 }, ticks: 1, reserveUsd: 1, volume24h: 1, token: A };
    const r = { date: "2026-11-23", tokens: [{ ...base, symbol: "GOOGLc" }] } as unknown as Parameters<typeof weeklyPost>[0];
    const quiet = { ...r, tokens: [{ ...base, symbol: "GOOGLc", gapMax: { gap: 0, ts: 0 }, gapMin: { gap: 0, ts: 0 } }] } as typeof r;
    const none = { ...r, tokens: [], notCovered: Array.from({ length: 236 }, () => ({})) } as unknown as typeof r;
    for (const l of ["en", "ms"] as const) {
      expect(weeklyPost(none, text(l), url)).toContain("236");
      for (const p of [weeklyPost(r, text(l), url), weeklyPost(quiet, text(l), url), weeklyPost(none, text(l), url)]) {
        expect(p.length).toBeLessThanOrEqual(280);
        expect(p).not.toMatch(/\{\w+\}/);
      }
    }
  });
});

describe("preview seed", () => {
  it("stores one report for Monday 16 Nov from the recorded ticks, both tokens covered", async () => {
    const { seedWeekly } = await import("../../src/weekly/seed.js");
    const d = db();
    for (const t of REC.tokens) readToken(d, t.address, t.symbol, 100n, 10n ** 18n);
    seedWeekly(d, REC);
    const r = JSON.parse(weeklyByDate(d, "2026-11-16")!.body) as { tokens: { symbol: string }[]; notCovered: unknown[] };
    expect(r.tokens.map((t) => t.symbol)).toEqual(["CRCLc", "TSLAc"]);
    expect(r.notCovered).toEqual([]);
  });
});
