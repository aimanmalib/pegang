import { describe, expect, it } from "vitest";
import { readJson } from "./lib.js";

describe("config shape", () => {
  it("flags has the PRD switches as booleans", () => {
    const flags = readJson<Record<string, unknown>>("config/flags.json");
    for (const k of ["mint_ui", "notices_onchain", "telegram", "ask", "us_block_mint"]) expect(typeof flags[k]).toBe("boolean");
  });

  it("bip v2 lists unique post numbers with ISO dates or null", () => {
    const bip = readJson<{ version: number; posts: { n: number; date: string | null; topic: string }[] }>("config/bip.json");
    expect(bip.version).toBe(2);
    expect(bip.posts.length).toBeGreaterThan(0);
    expect(new Set(bip.posts.map((p) => p.n)).size).toBe(bip.posts.length);
    for (const p of bip.posts) {
      expect(Number.isInteger(p.n) && p.n > 0).toBe(true);
      expect(p.date === null || /^\d{4}-\d{2}-\d{2}$/.test(p.date)).toBe(true);
      expect(p.topic).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it("bip v2 has one entry per day from dailyFrom to the last dated post, each listing the required tags", () => {
    const bip = readJson<{ dailyFrom: string; rules: { requiredTags: string[] }; posts: { date: string | null; tags?: string[]; second?: boolean }[] }>(
      "config/bip.json",
    );
    const daily = bip.posts.filter((p) => p.date !== null && p.date >= bip.dailyFrom && p.second !== true); // second: true = an extra post on a day
    const dates = daily.map((p) => p.date as string).sort();
    expect(dates[0]).toBe(bip.dailyFrom);
    const span = (Date.parse(dates[dates.length - 1] as string) - Date.parse(bip.dailyFrom)) / 86_400_000 + 1;
    expect(new Set(dates).size).toBe(span);
    expect(dates.length).toBe(span);
    for (const p of daily) expect(p.tags ?? [], p.date ?? "").toEqual(expect.arrayContaining(bip.rules.requiredTags));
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
