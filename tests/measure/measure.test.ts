// Pure parts of scripts/measure: percentile, sample ranking from Transfer logs, and the MEASURED.md section (frozen input).
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ES module script without types
import { describeBase, percentile, rankRecipients } from "../../scripts/measure/wallet-lookup.mjs";
// @ts-expect-error plain ES module script without types
import { coldSection, statsSection, walletSection } from "../../scripts/measure/render.mjs";
// @ts-expect-error plain ES module script without types
import { importStats, optionalStats, pickStats, pickSymbols, recordStats, statsFile } from "../../scripts/measure/stats.mjs";
// @ts-expect-error plain ES module script without types
import { dayIndex, isOk, projectWallets, recordRun, runFile } from "../../scripts/measure/wallet-cold.mjs";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pad = (a: string) => "0x" + "0".repeat(24) + a.slice(2);
const log = (token: string, to: string) => ({ address: token, topics: ["0xddf2", pad("0x" + "1".repeat(40)), pad(to)] });
const W1 = "0x" + "a".repeat(40);
const W2 = "0x" + "b".repeat(40);
const ZERO = "0x" + "0".repeat(40);

describe("measure helpers", () => {
  it("names the public site for an https base and the container otherwise", () => {
    expect(describeBase("https://example.org/")).toBe("public site https://example.org (through Cloudflare, from the host)");
    expect(describeBase("http://172.18.0.9:8080")).toContain("container on the host network");
  });

  it("nearest-rank percentile", () => {
    const v = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(v, 95)).toBe(19);
    expect(percentile(v, 50)).toBe(10);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 95)).toBeNull();
  });

  it("ranks recipients by distinct tokens and skips burns", () => {
    const logs = [log("0xT1", W1), log("0xT1", W2), log("0xT2", W2), log("0xT2", W2), log("0xT3", ZERO)];
    expect(rankRecipients(logs)).toEqual([
      { wallet: W2, tokensSeen: 2 },
      { wallet: W1, tokensSeen: 1 },
    ]);
  });

  it("writes the section from the measured file and states whether the target was met", () => {
    const m = {
      measuredAt: "2026-01-01T00:00:00.000Z",
      script: "s.mjs",
      base: "test server",
      headBlock: "1",
      tokensRead: 2,
      target: { metric: "p95", maxMs: 4000 },
      all: { n: 3, p50: 900, p95: 5000, max: 5000 },
      threePlus: { n: 2, p50: 1000, p95: 1500, max: 1500 },
      failed: 0,
      sampleSource: "fixture wallets",
      note: "Fixture note.",
    };
    const s = walletSection(m) as string;
    expect(s).toContain("| Wallets holding 3 or more tokens | 2 | 1.00 s | 1.50 s | 1.50 s |");
    expect(s).toContain("Result: met.");
    expect(s).toContain("Sample: fixture wallets.");
    expect(s).toContain("Fixture note.");
    expect(walletSection({ ...m, threePlus: { n: 1, p50: 4500, p95: 4500, max: 4500 } })).toContain("Result: not met.");
    expect(walletSection({ ...m, threePlus: { n: 0, p50: null, p95: null, max: null } })).toContain("no sampled wallet held 3 or more tokens");
  });

  it("cold lookups: project wallets are never sampled and a stale read does not count as fresh (ADR 0031)", () => {
    const own = projectWallets({ wallets: { deployer: "0x" + "A".repeat(40), attester: "0x" + "b".repeat(40), note: "x" } });
    expect([...own]).toEqual(["0x" + "a".repeat(40), "0x" + "b".repeat(40)]);
    expect(isOk({ status: 200, stale: false })).toBe(true);
    expect(isOk({ status: 200, stale: true })).toBe(false);
    expect(isOk({ status: 503, stale: false })).toBe(false);
  });

  it("cold lookups: one dated row per file with the 98% / 4 s target (frozen input)", () => {
    const row = { at: "2026-12-07T18:00:00.000Z", base: "https://site.example", headBlock: "123", n: 50, ok: 49, p50_ms: 900, p95_ms: 3100, node_order: ["a.example", "b.example"] };
    const out = coldSection([row, { ...row, ok: 48 }]);
    expect(out).toContain("| 2026-12-07T18:00:00.000Z | https://site.example | 123 | 50 | 49 | 0.90 s | 3.10 s | a.example, b.example | met |");
    expect(out).toContain("| 123 | 50 | 48 | 0.90 s | 3.10 s | a.example, b.example | not met |");
    expect(coldSection([])).toBe("");
  });

  it("cold lookups: each run adds its own file and row; a later run never replaces an earlier one (fixture runs)", () => {
    const root = mkdtempSync(join(tmpdir(), "pegang-measure-"));
    try {
      mkdirSync(join(root, "evidence"));
      mkdirSync(join(root, "docs"));
      const run = { n: 50, ok: 50, p50_ms: 1800, p95_ms: 4240, at: "2026-12-07T17:44:00.849Z", node_order: ["a.example"], headBlock: "100", base: "https://site.example" };
      const later = { ...run, p95_ms: 2460, at: "2026-12-07T17:52:31.814Z", headBlock: "200" };
      expect(runFile(run.at)).toBe("wallet-cold-20261207-1744.json");
      recordRun(root, run);
      recordRun(root, later);
      expect(readdirSync(join(root, "evidence")).sort()).toEqual(["wallet-cold-20261207-1744.json", "wallet-cold-20261207-1752.json", "wallet-cold-20261207.json"]);
      const day = JSON.parse(readFileSync(join(root, "evidence/wallet-cold-20261207.json"), "utf8"));
      expect(day).toEqual(dayIndex(root, "20261207"));
      expect(day.p95_ms).toBe(2460);
      expect(day.latest_file).toBe("evidence/wallet-cold-20261207-1752.json");
      expect(day.runs.map((r: { p95_ms: number; met: boolean }) => [r.p95_ms, r.met])).toEqual([[4240, false], [2460, true]]);
      const md = readFileSync(join(root, "docs/MEASURED.md"), "utf8");
      expect(md).toContain("| 2026-12-07T17:44:00.849Z | https://site.example | 100 | 50 | 50 | 1.80 s | 4.24 s | a.example | not met |");
      expect(md).toContain("| 2026-12-07T17:52:31.814Z | https://site.example | 200 | 50 | 50 | 1.80 s | 2.46 s | a.example | met |");
      expect(md.indexOf("17:44:00")).toBeLessThan(md.indexOf("17:52:31"));
      expect(() => recordRun(root, { ...later, p95_ms: 1000 })).toThrow();
      expect(JSON.parse(readFileSync(join(root, "evidence/wallet-cold-20261207-1752.json"), "utf8")).p95_ms).toBe(2460);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("live counts: one row per read with its Base block; a missing field is an error, not a number (frozen input)", () => {
    const body = { tokensMonitored: 9, latestBlock: "555", notices: 4, noticesOnchain: 0, other: 1 };
    const r = pickStats(body, "2026-12-07T18:30:05.123Z", "https://site.example/x");
    expect(r).toEqual({ at: "2026-12-07T18:30:05.123Z", base: "https://site.example", latestBlock: "555", tokensMonitored: 9, notices: 4, noticesOnchain: 0, script: "scripts/measure/stats.mjs" });
    expect(() => pickStats({ ...body, notices: undefined }, r.at, "https://site.example")).toThrow(/notices/);
    expect(statsSection([r])).toContain("| 2026-12-07T18:30:05.123Z | https://site.example | 555 | 9 | 4 | 0 |");
    expect(statsSection([])).toBe("");
  });

  it("stats keeps the form counts only when present, and the monitored symbols sorted (J2d)", () => {
    const usage = { last7d: { wallet_lookups: 2, v1_calls_program: 0, mcp_calls: 1 } };
    expect(optionalStats({ distributions: 13, ratioChanges: 0, usage })).toEqual({ distributions: 13, ratioChanges: 0, usage7d: usage.last7d });
    expect(optionalStats({ distributions: null })).toEqual({});
    expect(pickSymbols([{ symbol: "NVDAc" }, { symbol: "AAPLc" }, { symbol: "NVDAc" }])).toEqual(["AAPLc", "NVDAc"]);
    expect(() => pickSymbols([])).toThrow(/empty/);
    expect(() => pickSymbols([{ name: "x" }])).toThrow(/symbol/);
  });

  it("live counts: two reads in the same minute both stay and both render (fixture reads)", () => {
    const root = mkdtempSync(join(tmpdir(), "pegang-stats-"));
    try {
      mkdirSync(join(root, "evidence/measured"), { recursive: true });
      mkdirSync(join(root, "docs"));
      const a = { at: "2026-12-07T18:30:05.000Z", base: "https://site.example", latestBlock: "100", tokensMonitored: 9, notices: 4, noticesOnchain: 0 };
      const b = { ...a, at: "2026-12-07T18:30:41.000Z", latestBlock: "118", notices: 5 };
      expect(statsFile(a.at)).toBe("stats-20261207-183005.json");
      recordStats(root, a);
      recordStats(root, b);
      expect(readdirSync(join(root, "evidence/measured")).sort()).toEqual(["stats-20261207-183005.json", "stats-20261207-183041.json"]);
      expect(() => recordStats(root, { ...b, notices: 99 })).toThrow();
      const md = readFileSync(join(root, "docs/MEASURED.md"), "utf8");
      expect(md).toContain("| 2026-12-07T18:30:05.000Z | https://site.example | 100 | 9 | 4 | 0 |");
      expect(md).toContain("| 2026-12-07T18:30:41.000Z | https://site.example | 118 | 9 | 5 | 0 |");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("daily reads saved outside the repo are imported once; a misnamed or foreign file is refused (J2e)", () => {
    const root = mkdtempSync(join(tmpdir(), "pegang-stats-"));
    try {
      mkdirSync(join(root, "evidence/measured"), { recursive: true });
      mkdirSync(join(root, "docs"));
      mkdirSync(join(root, "daily"));
      const a = { at: "2026-12-10T00:15:07.000Z", base: "https://site.example", latestBlock: "200", tokensMonitored: 9, notices: 6, noticesOnchain: 1, script: "scripts/measure/stats.mjs" };
      const f = join(root, "daily", statsFile(a.at));
      writeFileSync(f, JSON.stringify(a));
      expect(importStats(root, [f])).toEqual(["stats-20261210-001507.json"]);
      expect(importStats(root, [f])).toEqual([]);
      expect(readFileSync(join(root, "docs/MEASURED.md"), "utf8")).toContain("| 2026-12-10T00:15:07.000Z | https://site.example | 200 | 9 | 6 | 1 |");
      const wrong = join(root, "daily", "stats-20261210-000000.json");
      writeFileSync(wrong, JSON.stringify(a));
      expect(() => importStats(root, [wrong])).toThrow(/named after its time/);
      const b = { ...a, at: "2026-12-10T00:16:00.000Z", script: "other" };
      const g = join(root, "daily", statsFile(b.at));
      writeFileSync(g, JSON.stringify(b));
      expect(() => importStats(root, [g])).toThrow(/stats.mjs/);
      const c: Record<string, unknown> = { ...a, at: "2026-12-10T00:17:00.000Z" };
      delete c.notices;
      const h = join(root, "daily", statsFile(String(c.at)));
      writeFileSync(h, JSON.stringify(c));
      expect(() => importStats(root, [h])).toThrow(/notices missing/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
