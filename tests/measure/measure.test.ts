// Pure parts of scripts/measure: percentile, sample ranking from Transfer logs, and the MEASURED.md section (frozen input).
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ES module script without types
import { describeBase, percentile, rankRecipients } from "../../scripts/measure/wallet-lookup.mjs";
// @ts-expect-error plain ES module script without types
import { coldSection, walletSection } from "../../scripts/measure/render.mjs";
// @ts-expect-error plain ES module script without types
import { isOk, projectWallets } from "../../scripts/measure/wallet-cold.mjs";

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
    const row = { at: "2026-12-07T18:00:00.000Z", base: "https://site.example", n: 50, ok: 49, p50_ms: 900, p95_ms: 3100, node_order: ["a.example", "b.example"] };
    const out = coldSection([row, { ...row, ok: 48 }]);
    expect(out).toContain("| 2026-12-07T18:00:00.000Z | https://site.example | 50 | 49 | 0.90 s | 3.10 s | a.example, b.example | met |");
    expect(out).toContain("| 50 | 48 | 0.90 s | 3.10 s | a.example, b.example | not met |");
    expect(coldSection([])).toBe("");
  });
});
