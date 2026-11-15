import { describe, expect, it } from "vitest";
import { readJson } from "./lib.js";

describe("config shape", () => {
  it("flags has the PRD switches as booleans", () => {
    const flags = readJson<Record<string, unknown>>("config/flags.json");
    for (const k of ["mint_ui", "notices_onchain", "telegram", "ask", "us_block_mint"]) expect(typeof flags[k]).toBe("boolean");
  });

  it("bip lists posts numbered from 1 with ISO dates or null", () => {
    const bip = readJson<{ posts: { n: number; target: string | null; topic: string }[] }>("config/bip.json");
    expect(bip.posts.length).toBeGreaterThan(0);
    bip.posts.forEach((p, i) => {
      expect(p.n).toBe(i + 1);
      expect(p.target === null || /^\d{4}-\d{2}-\d{2}$/.test(p.target)).toBe(true);
      expect(p.topic).toMatch(/^[a-z0-9-]+$/);
    });
  });

  it("limits has a numeric dividend classification threshold", () => {
    const limits = readJson<{ engine: { dividend_like_max_pct: unknown } }>("config/limits.json");
    expect(typeof limits.engine.dividend_like_max_pct).toBe("number");
  });

  it("mainnet config targets Base mainnet", () => {
    expect(readJson<{ chainId: number }>("config/mainnet.json").chainId).toBe(8453);
  });
});

describe("gate thresholds", () => {
  it("contract coverage minimum is a percentage", () => {
    const pct = readJson<{ gate: { contractLineCoverageMinPct: number } }>("config/limits.json").gate.contractLineCoverageMinPct;
    expect(pct).toBeGreaterThan(0);
    expect(pct).toBeLessThanOrEqual(100);
  });
});
